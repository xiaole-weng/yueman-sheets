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

    const PAGE = 500
    let offset = 0
    while (true) {
      const rows = await prisma.excelRow.findMany({
        where: { sheetId: s.id },
        orderBy: { rowIndex: 'asc' },
        skip: offset,
        take: PAGE,
      })
      if (!rows.length) break
      for (const r of rows) {
        ws.addRow(cols.map(c => (r.data as any)?.[c.key] ?? '')).commit()
      }
      offset += PAGE
    }
    ws.commit()
  }

  await writer.commit()
  pass.end()

  const buf = Buffer.concat(chunks)
  return new Response(buf, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(file.fileName)}"`,
    },
  })
}