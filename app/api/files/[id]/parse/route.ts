import { NextRequest } from 'next/server'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { Readable } from 'stream'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

function extractConditions(xml: string) {
  const conditions: any[] = []
  const cfRegex = /<conditionalFormatting[^>]*sqref="([^"]+)"[^>]*>([\s\S]*?)<\/conditionalFormatting>/g
  let m
  while ((m = cfRegex.exec(xml))) {
    const ref = m[1]
    const body = m[2]
    const ruleRegex = /<cfRule[^>]*type="([^"]+)"[^>]*>([\s\S]*?)<\/cfRule>/g
    let r
    while ((r = ruleRegex.exec(body))) {
      const type = r[1]
      const ruleBody = r[2]
      const formulas: string[] = []
      const fRegex = /<formula>([\s\S]*?)<\/formula>/g
      let f
      while ((f = fRegex.exec(ruleBody))) formulas.push(f[1])
      conditions.push({ ref, type, formulae: formulas })
    }
  }
  return conditions
}

function excelDateToStr(n: number): string {
  const d = new Date(Math.round((n - 25569) * 86400 * 1000))
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}/${m}/${day}`
}

function cellToValue(v: any, isDateCol = false): any {
  if (v == null) return ''
  if (typeof v === 'number') {
    if (isDateCol && v > 20000 && v < 80000) return excelDateToStr(v)
    return v
  }
  if (typeof v === 'string' || typeof v === 'boolean') return v
  if (v instanceof Date) {
    const y = v.getFullYear()
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const day = String(v.getDate()).padStart(2, '0')
    return `${y}/${m}/${day}`
  }
  if (typeof v === 'object') {
    if ('result' in v) return cellToValue(v.result, isDateCol)
    if ('text' in v) return v.text
    if ('richText' in v && Array.isArray(v.richText)) {
      return v.richText.map((t: any) => t.text || '').join('')
    }
    if ('sharedFormula' in v) return ''
  }
  return String(v)
}

// Excel 主题色索引 -> ARGB（Office 默认主题，覆盖红/绿/蓝/黄等常用色）
const THEME_COLORS: Record<number, string> = {
  0: 'FFFFFFFF', // lt1
  1: 'FF000000', // dk1
  2: 'FFE7E6E6', // lt2
  3: 'FF44546A', // dk2
  4: 'FF4472C4', // accent1 蓝
  5: 'FFED7D31', // accent2 橙
  6: 'FFA5A5A5', // accent3 灰
  7: 'FFFFC000', // accent4 黄
  8: 'FF5B9BD5', // accent5 浅蓝
  9: 'FF70AD47', // accent6 绿
}

// Excel indexed 调色板（常用部分：0-15 标准色，16-31 等）
const INDEXED_COLORS: Record<number, string> = {
  0: 'FF000000', 1: 'FFFFFFFF', 2: 'FFFF0000', 3: 'FF00FF00',
  4: 'FF0000FF', 5: 'FFFFFF00', 6: 'FFFF00FF', 7: 'FF00FFFF',
  8: 'FF000000', 9: 'FFFFFFFF', 10: 'FFFF0000', 11: 'FF00FF00',
  12: 'FF0000FF', 13: 'FFFFFF00', 14: 'FFFF00FF', 15: 'FF00FFFF',
  16: 'FF800000', 17: 'FF008000', 18: 'FF000080', 19: 'FF808000',
  20: 'FF800080', 21: 'FF008080', 22: 'FFC0C0C0', 23: 'FF808080',
}

function argbToHex(argb?: string): string | undefined {
  if (!argb) return undefined
  const s = String(argb).trim()
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase()
  if (/^[0-9a-fA-F]{8}$/.test(s)) return '#' + s.slice(2).toUpperCase()
  if (/^[0-9a-fA-F]{6}$/.test(s)) return '#' + s.toUpperCase()
  return undefined
}

function resolveColor(c: any): string | undefined {
  if (!c) return undefined
  if (c.argb) return argbToHex(c.argb)
  if (c.rgb) return argbToHex(c.rgb)
  if (typeof c.theme === 'number') return argbToHex(THEME_COLORS[c.theme])
  if (typeof c.indexed === 'number') return argbToHex(INDEXED_COLORS[c.indexed])
  return undefined
}

function extractCellStyle(cell: any): { font?: string; bg?: string } | null {
  const out: { font?: string; bg?: string } = {}
  try {
    const fontHex = resolveColor(cell?.font?.color)
    if (fontHex) out.font = fontHex

    const fill = cell?.fill
    if (fill && fill.type === 'pattern') {
      // solid：fgColor 是底色；none：视为无填充（前端筛 __none__ 会命中）
      if (fill.pattern === 'solid') {
        const fg = resolveColor(fill.fgColor)
        if (fg) out.bg = fg
      } else if (fill.pattern === 'none') {
        const fg = resolveColor(fill.fgColor)
        // 明确白色填充也写入，其余忽略
        if (fg === '#FFFFFF') out.bg = '#FFFFFF'
      }
    }
  } catch {}
  return Object.keys(out).length ? out : null
}

function isSummaryRow(obj: Record<string, any>, columns: { key: string; label: string }[]): boolean {
  const firstCols = columns.slice(0, 3).map(c => String(obj[c.key] ?? '').trim())
  return firstCols.some(v => /^(合计|总计|小计|合计:|总计:|小计:)/.test(v))
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)

  const file = await prisma.excelFile.findUnique({ where: { id } })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
  if (!file.data) return Response.json({ error: '缺少原文件' }, { status: 400 })

  if (file.parseStatus === 'parsing') return Response.json({ ok: true, status: 'parsing' })
  if (file.parseStatus === 'done' && file.parsed) return Response.json({ ok: true, status: 'done' })

  await prisma.excelFile.update({
    where: { id },
    data: { parseStatus: 'parsing', parseError: null },
  })

  setImmediate(() => {
    parseFile(id).catch(e => console.error('parse background error:', e))
  })

  return Response.json({ ok: true, status: 'parsing' })
}

async function parseFile(id: number) {
  try {
    const file = await prisma.excelFile.findUnique({ where: { id } })
    if (!file || !file.data) throw new Error('缺少原文件')

    const buf = Buffer.from(new Uint8Array(file.data))

    const existing = await prisma.excelSheet.count({ where: { fileId: id } })
    if (existing > 0) {
      await prisma.excelFile.update({ where: { id }, data: { parsed: true, parseStatus: 'done' } })
      return
    }

    let sheetMeta: Record<string, { merges: string[]; colWidths: Record<string, number>; conditions: any[] }> = {}
    try {
      const zip = await JSZip.loadAsync(buf)
      const sheetFiles = Object.keys(zip.files).filter(p => /^xl\/worksheets\/sheet\d+\.xml$/.test(p)).sort()
      for (let i = 0; i < sheetFiles.length; i++) {
        const xml = await zip.files[sheetFiles[i]].async('string')
        const merges: string[] = []
        const mergeRegex = /<mergeCell ref="([^"]+)"\/>/g
        let mm
        while ((mm = mergeRegex.exec(xml))) merges.push(mm[1])

        const colWidths: Record<string, number> = {}
        const colRegex = /<col[^>]*min="(\d+)"[^>]*max="(\d+)"[^>]*width="([\d.]+)"/g
        let cm
        while ((cm = colRegex.exec(xml))) {
          const min = Number(cm[1]), max = Number(cm[2]), w = Number(cm[3])
          const cap = Math.min(max, 60)
          for (let c = min; c <= cap; c++) colWidths[`col_${c - 1}`] = w
        }

        sheetMeta[`sheet_${i}`] = { merges, colWidths, conditions: extractConditions(xml) }
      }
    } catch (e) {
      console.warn('元数据解析失败', e)
    }

    const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from(buf), {
      entries: 'emit',
      sharedStrings: 'cache',
      worksheets: 'emit',
      styles: 'cache',
     cellProps: true,   // 关键：让每个 cell 挂载 style，颜色才能读到
    })

    let sheetIdx = 0

    for await (const worksheet of reader) {
      const sheetName = (worksheet as any).name || `Sheet${sheetIdx + 1}`
      const meta = sheetMeta[`sheet_${sheetIdx}`] || { merges: [], colWidths: {}, conditions: [] }

      let columns: { key: string; label: string }[] = []
      let rowIndex = 0
      let buffer: any[] = []
      let statusKeyDetected: string | null = null
      let statusDetected = false
      let dateKeys: Record<string, boolean> = {}

      const sheet = await prisma.excelSheet.create({
        data: {
          fileId: id,
          name: sheetName,
          columns: [],
          merges: meta.merges,
          colWidths: meta.colWidths,
          conditions: sheetIdx === 0 ? meta.conditions : [],
          sortOrder: sheetIdx,
        },
      })

      const flush = async () => {
        if (!buffer.length) return
        const base = await prisma.excelRow.count({ where: { sheetId: sheet.id } })
        await prisma.excelRow.createMany({
          data: buffer.map((data, i) => ({ sheetId: sheet.id, rowIndex: base + i + 1, data })),
        })
        buffer = []
      }

      for await (const row of worksheet as any) {
        const raw: Record<string, any> = {}
        const rawStyles: Record<string, { font?: string; bg?: string }> = {}
        let maxCol = 0
        row.eachCell({ includeEmpty: true }, (cell: any, colNumber: number) => {
          maxCol = Math.max(maxCol, colNumber)
          const key = `col_${colNumber - 1}`
          raw[key] = cell.value
          const st = extractCellStyle(cell)
          if (st) rawStyles[key] = st
        })

        if (rowIndex === 0) {
          const obj: Record<string, any> = {}
          for (let c = 0; c < Math.max(maxCol, Object.keys(raw).length); c++) {
            const key = `col_${c}`
            obj[key] = cellToValue(raw[key], false)
          }
          columns = []
          for (let c = 0; c < Math.max(maxCol, Object.keys(obj).length); c++) {
            const key = `col_${c}`
            const label = String(obj[key] ?? '').trim() || `列${c + 1}`
            columns.push({ key, label })
            dateKeys[key] = /日期|时间|出生|下款|结束|收款/.test(label)
          }
          await prisma.excelSheet.update({ where: { id: sheet.id }, data: { columns } })
        } else {
          const obj: Record<string, any> = {}
          Object.keys(raw).forEach(k => {
            obj[k] = cellToValue(raw[k], !!dateKeys[k])
          })

          if (Object.keys(rawStyles).length > 0) {
            obj.__styles = rawStyles
          }

          if (!statusDetected) {
            const counts: Record<string, number> = {}
            Object.keys(raw).forEach(k => {
              const v = String(obj[k] ?? '')
              if (v === '✅' || v === '❌' || v === '🟢') counts[k] = (counts[k] || 0) + 1
            })
            const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
            if (best && best[1] >= 1) {
              statusKeyDetected = best[0]
              statusDetected = true
              columns = columns.map(c => c.key === statusKeyDetected ? { ...c, key: 'col_status', label: '状态' } : c)
              await prisma.excelSheet.update({ where: { id: sheet.id }, data: { columns } })
            }
          }

          if (statusKeyDetected) {
            obj['col_status'] = obj[statusKeyDetected] ?? ''
          } else if (!('col_status' in obj)) {
            obj['col_status'] = ''
          }

          // 标记合计行，前端汇总跳过
          if (isSummaryRow(obj, columns)) {
            obj.__summary = true
          }

          const hasContent = Object.entries(obj).some(([k, v]) => {
            if (k === '__styles' || k === '__summary' || k === 'col_status') return false
            return String(v ?? '').trim() !== ''
          })

          // 保留空行（标记 __empty），保证 rowIndex 与 Excel 真实行号一致，合并单元格 ref 不错位
          if (!hasContent) {
            obj.__empty = true
          }
          buffer.push(obj)
          if (buffer.length >= 500) await flush()
        }
        rowIndex++
      }

      await flush()
      sheetIdx++
    }

    await prisma.excelFile.update({ where: { id }, data: { parsed: true, parseStatus: 'done' } })
  } catch (e: any) {
    console.error('parse error:', e)
    await prisma.excelFile.update({
      where: { id },
      data: { parseStatus: 'error', parseError: e?.message || '解析失败' },
    })
  }
}