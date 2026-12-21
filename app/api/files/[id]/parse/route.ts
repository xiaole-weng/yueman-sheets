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
  return d.toISOString().slice(0, 10)
}

function cellToValue(v: any): any {
  if (v == null) return ''
  if (typeof v === 'number') {
    if (v > 40000 && v < 60000) return excelDateToStr(v)
    return v
  }
  if (typeof v === 'string' || typeof v === 'boolean') return v
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object') {
    if ('result' in v) return cellToValue(v.result)
    if ('text' in v) return v.text
    if ('richText' in v && Array.isArray(v.richText)) {
      return v.richText.map((t: any) => t.text || '').join('')
    }
    if ('sharedFormula' in v) return ''
  }
  return String(v)
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)

  const file = await prisma.excelFile.findUnique({ where: { id } })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
  if (!file.data) return Response.json({ error: '缺少原文件' }, { status: 400 })

  if (file.parseStatus === 'parsing' || file.parseStatus === 'done') {
    return Response.json({ ok: true, status: file.parseStatus })
  }

  await prisma.excelFile.update({
    where: { id },
    data: { parseStatus: 'parsing', parseError: null },
  })

  setImmediate(() => {
    parseFile(id).catch(e => {
      console.error('parse background error:', e)
    })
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
      styles: 'ignore',
    })

    let sheetIdx = 0

    for await (const worksheet of reader) {
      const sheetName = (worksheet as any).name || `Sheet${sheetIdx + 1}`
      const meta = sheetMeta[`sheet_${sheetIdx}`] || { merges: [], colWidths: {}, conditions: [] }

      let columns: { key: string; label: string }[] = []
      let rowIndex = 0
      let buffer: any[] = []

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
        const obj: Record<string, any> = {}
        let maxCol = 0
        row.eachCell({ includeEmpty: true }, (cell: any, colNumber: number) => {
          maxCol = Math.max(maxCol, colNumber)
          obj[`col_${colNumber - 1}`] = cellToValue(cell.value)
        })

        if (rowIndex === 0) {
          columns = []
          for (let c = 0; c < Math.max(maxCol, Object.keys(obj).length); c++) {
            const key = `col_${c}`
            const label = String(obj[key] ?? '').trim() || `列${c + 1}`
            columns.push({ key, label })
          }

          const hasCol10 = columns.some(c => c.key === 'col_10')
          const hasStatus = columns.some(c => c.key === 'col_status')

          if (!hasCol10 && !hasStatus) {
            columns.push({ key: 'col_status', label: '状态' })
          } else if (hasCol10) {
            columns = columns.map(c => c.key === 'col_10' ? { ...c, label: '状态' } : c)
          }

          await prisma.excelSheet.update({ where: { id: sheet.id }, data: { columns } })
        } else {
          if (Object.values(obj).some(v => String(v ?? '').trim() !== '')) {
            if (!('col_status' in obj) && !('col_10' in obj)) obj['col_status'] = ''
            buffer.push(obj)
            if (buffer.length >= 500) await flush()
          }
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