import { NextRequest } from 'next/server'
import ExcelJS from 'exceljs'
import { PassThrough } from 'stream'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

function toArgb(hex: string): string {
  const s = String(hex || '').replace('#', '').toUpperCase()
  if (s.length === 6) return 'FF' + s
  if (s.length === 8) return s
  return 'FF000000'
}

function colKeyToLetter(key: string): string {
  // col_0 -> A, col_25 -> Z, col_26 -> AA
  const idx = Number(String(key).replace(/^col_/, ''))
  let n = Number.isFinite(idx) ? idx : 0
  let s = ''
  while (n >= 0) {
    s = String.fromCharCode(65 + (n % 26)) + s
    n = Math.floor(n / 26) - 1
  }
  return s
}

function cellToExport(v: any): any {
  if (v == null) return ''
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v
  if (v instanceof Date) return v
  if (typeof v === 'object') {
    if ('result' in v) return cellToExport((v as any).result)
    if ('text' in v) return (v as any).text
    if ('richText' in v && Array.isArray((v as any).richText)) {
      return (v as any).richText.map((t: any) => t.text || '').join('')
    }
    if ('formula' in v || 'sharedFormula' in v) {
      const r = (v as any).result
      if (r !== undefined) return cellToExport(r)
    }
  }
  return String(v)
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const file = await prisma.excelFile.findUnique({
    where: { id },
    include: { sheets: { orderBy: { sortOrder: 'asc' } } },
  })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  // 管理员/超级管理员只读查看，同样允许导出（不能修改，但可以下载查看）

  const lower = file.fileName.toLowerCase()
  if (file.fileType === 'zip' || lower.endsWith('.zip')) {
    return new Response(Buffer.from(file.data || []), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      },
    })
  }

  const pass = new PassThrough()
  const chunks: Buffer[] = []
  pass.on('data', (chunk: Buffer) => chunks.push(chunk))

  const writer = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: pass,
    useSharedStrings: false,
    useStyles: true,
  })

  for (const s of file.sheets) {
    const ws = writer.addWorksheet(s.name)
    const cols = (s.columns as any[]) || []
    const colWidths = (s.colWidths as any) || {}

    // 表头
    const headerRow = ws.addRow(cols.map(c => c.label ?? c.title ?? c.key))
    cols.forEach((c, idx) => {
      const cell = headerRow.getCell(idx + 1)
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } }
      cell.alignment = { vertical: 'middle', horizontal: 'center' }
    })
    headerRow.commit()

    // 列宽（优先 colWidths，其次 col.width）
    cols.forEach((c, idx) => {
      let w = Number(colWidths[c.key] ?? c.width ?? 100)
      if (Number.isFinite(w) && w > 0) {
        // 网页 px 约按 7px ≈ 1 字符宽度换算
        ws.getColumn(idx + 1).width = Math.max(8, Math.round(w / 7))
      }
    })

    // 读取数据行（排除标记行）
    const PAGE = 500
    let offset = 0
    const allRows: any[] = []
    while (true) {
      const rows = await prisma.excelRow.findMany({
        where: { sheetId: s.id },
        orderBy: { rowIndex: 'asc' },
        skip: offset,
        take: PAGE,
      })
      if (!rows.length) break
      for (const r of rows) {
        const data = (r.data as any) || {}
        if (data.__deleted || data.__summary || data.__empty) continue
        allRows.push({ r, data })
      }
      offset += PAGE
    }

    // 当前筛选/排序：前端可以把筛选条件通过 query 传过来（可选）
    // ?filterCol=col_2&filterValues=a,b,c&sortCol=col_0&sortDir=asc
    const filterCol = req.nextUrl.searchParams.get('filterCol')
    const filterValuesRaw = req.nextUrl.searchParams.get('filterValues')
    const sortCol = req.nextUrl.searchParams.get('sortCol')
    const sortDir = req.nextUrl.searchParams.get('sortDir') || 'asc'

    let outRows = [...allRows]
    if (filterCol && filterValuesRaw) {
      const set = new Set(filterValuesRaw.split('\u0001').map(v => v))
      outRows = outRows.filter(({ data }) => set.has(String(data[filterCol] ?? '').trim()))
    }
    if (sortCol) {
      const dir = sortDir === 'desc' ? -1 : 1
      outRows.sort((a, b) => {
        const av = String(a.data[sortCol] ?? '')
        const bv = String(b.data[sortCol] ?? '')
        const an = Number(av), bn = Number(bv)
        if (Number.isFinite(an) && Number.isFinite(bn)) return (an - bn) * dir
        return av.localeCompare(bv) * dir
      })
    }

    // 写数据行（含样式）
    // 网页上带 ✅/❌/🟢 下拉的列，导出时也带上下拉（数据验证），保持和网页一致
    const STATUS_EMOJIS = new Set(['✅', '❌', '🟢'])
    const statusCols = new Set(
      cols
        .filter(c => outRows.some(({ data }) => STATUS_EMOJIS.has(String(data[c.key] ?? '').trim())))
        .map(c => c.key),
    )
    for (const { data } of outRows) {
      const row = ws.addRow(cols.map(c => cellToExport(data[c.key] ?? '')))
      const styles = (data.__styles || {}) as Record<string, any>
      cols.forEach((c, idx) => {
        const cell = row.getCell(idx + 1)
        if (statusCols.has(c.key)) {
          cell.dataValidation = { type: 'list', allowBlank: true, formulae: ['"✅,❌,🟢"'] }
        }
        const st = styles[c.key]
        if (!st) return
        if (st.font) {
          cell.font = { ...(cell.font || {}), color: { argb: toArgb(st.font) } }
        }
        if (st.bg) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: toArgb(st.bg) } }
        }
      })
      row.commit()
    }

    // 合并单元格：按 __merge 写回（r1/c1/r2/c2 是网页 allRows 下标；
    // 导出里排除空行后行号可能略有偏差，这里按导出顺序累计行号）
    const mergeList: string[] = []
    outRows.forEach(({ data }, i) => {
      const m = data.__merge
      if (m && typeof m === 'object') {
        const r1 = i + 2
        const r2 = r1 + (Number(m.r2) - Number(m.r1))
        const c1 = Number(m.c1) + 1
        const c2 = Number(m.c2) + 1
        mergeList.push(`${colKeyToLetter('col_' + (c1 - 1))}${r1}:${colKeyToLetter('col_' + (c2 - 1))}${r2}`)
      }
    })
    mergeList.forEach(ref => { try { ws.mergeCells(ref) } catch {} })

    // 条件格式：把 sheet.conditions 原样写回（expression 类型为主）
    const conditions = (s.conditions as any[]) || []
    if (Array.isArray(conditions)) {
      conditions.forEach((cond: any) => {
        try {
          const ref = String(cond.ref || '')
          const formulae = Array.isArray(cond.formulae) ? cond.formulae : []
          if (!ref || !formulae.length) return
          ws.addConditionalFormatting({
            ref,
            rules: [
              {
                type: 'expression',
                priority: 1,
                formulae,
                style: {
                  fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFC6EFCE' } },
                },
              },
            ],
          })
        } catch {}
      })
    }

    // 自动筛选（打开表头筛选下拉），并把网页上当前的筛选条件一起写进去
    try {
      const lastRow = Math.max(1, outRows.length + 1)
      const lastColIdx = Math.max(0, cols.length - 1)
      const filterIdx = filterCol ? cols.findIndex(c => c.key === filterCol) : -1
      if (filterIdx >= 0 && filterValuesRaw) {
        const values = filterValuesRaw.split('\u0001').filter(v => v !== '')
        ws.autoFilter = {
          from: { row: 1, column: 1 },
          to: { row: lastRow, column: lastColIdx + 1 },
          columns: [{ colId: filterIdx + 1, filterButton: true, filters: values }],
        } as any
      } else {
        ws.autoFilter = `A1:${colKeyToLetter(cols[lastColIdx].key)}${lastRow}`
      }
    } catch {}

    ws.commit()
  }

  await writer.commit()
  pass.end()

  const buf = Buffer.concat(chunks)
  return new Response(buf, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    },
  })
}