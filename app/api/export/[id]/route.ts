import { NextRequest } from 'next/server'
import ExcelJS from 'exceljs'
import { PassThrough } from 'stream'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const file = await prisma.excelFile.findUnique({
    where: { id },
    include: { sheets: { orderBy: { sortOrder: 'asc' } } },
  })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })

  const lower = file.fileName.toLowerCase()

  // zip / 压缩包 / 非 xlsx 原样导出
  if (file.fileType === 'zip' || lower.endsWith('.zip')) {
    const buf = Buffer.from(file.data || [])
    return new Response(buf, {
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
    const cols = s.columns as any[]
    ws.addRow(cols.map(c => c.label)).commit()

    // 写回列宽
    const colWidths = (s.colWidths as any) || {}
    cols.forEach((c, idx) => {
      const w = colWidths[c.key]
      if (typeof w === 'number' && w > 0) {
        ws.getColumn(idx + 1).width = w
      }
    })

    // 写回合并单元格
    const merges = (s.merges as any) || []
    if (Array.isArray(merges)) {
      merges.forEach((ref: any) => {
        try { ws.mergeCells(String(ref)) } catch {}
      })
    }

    const PAGE = 500
    let offset = 0
    let rowNum = 1
    while (true) {
      const rows = await prisma.excelRow.findMany({
        where: { sheetId: s.id },
        orderBy: { rowIndex: 'asc' },
        skip: offset,
        take: PAGE,
      })
      if (!rows.length) break
      for (const r of rows) {
        rowNum++
        const data = (r.data as any) || {}
        const row = ws.addRow(cols.map(c => data[c.key] ?? ''))
        // 写回字体色/填充色
        const styles = (data.__styles || {}) as Record<string, any>
        cols.forEach((c, idx) => {
          const st = styles[c.key]
          if (!st) return
          const cell = row.getCell(idx + 1)
          if (st.font) {
            cell.font = { ...(cell.font || {}), color: { argb: toArgb(st.font) } }
          }
          if (st.bg) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: toArgb(st.bg) },
            }
          }
        })
        row.commit()
      }
      offset += PAGE
    }

    // 写回条件格式
    const conditions = (s.conditions as any) || []
    if (Array.isArray(conditions)) {
      conditions.forEach((cond: any) => {
        try {
          const ref = String(cond.ref || '')
          const formulae = Array.isArray(cond.formulae) ? cond.formulae : []
          if (!ref || !formulae.length) return
          const [start, end] = ref.split(':')
          const range = end ? `${start}:${end}` : start
          ws.addConditionalFormatting({
            ref: range,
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

function toArgb(hex: string): string {
  const s = String(hex || '').replace('#', '').toUpperCase()
  if (s.length === 6) return 'FF' + s
  if (s.length === 8) return s
  return 'FF000000'
}