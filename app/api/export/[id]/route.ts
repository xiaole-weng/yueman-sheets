import { NextRequest } from 'next/server'
import ExcelJS from 'exceljs'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

function parseRef(ref: string) {
  const m = ref.split(':')
  return { start: m[0], end: m[1] || m[0] }
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const file = await prisma.excelFile.findUnique({
    where: { id },
    include: { sheets: { orderBy: { sortOrder: 'asc' } } },
  })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })

  const wb = new ExcelJS.Workbook()
  for (const s of file.sheets) {
    const ws = wb.addWorksheet(s.name)
    const cols = s.columns as any[]
    ws.addRow(cols.map(c => c.label))

    const rows = await prisma.excelRow.findMany({ where: { sheetId: s.id }, orderBy: { id: 'asc' } })
    rows.forEach(r => {
      ws.addRow(cols.map(c => (r.data as any)?.[c.key] ?? ''))
    })

    const colWidths = (s.colWidths || {}) as Record<string, number>
    cols.forEach((c, idx) => {
      const w = colWidths[c.key]
      if (w) ws.getColumn(idx + 1).width = w
    })

    ;((s.merges as string[]) || []).forEach(m => {
      try { ws.mergeCells(m) } catch {}
    })

    const conditions = (s.conditions || []) as any[]
    conditions.forEach((rule: any) => {
      if (!rule.formulae || !rule.formulae[0]) return
      const { start, end } = parseRef(rule.ref || 'A1')
      ws.addConditionalFormatting({
        ref: `${start}:${end}`,
        rules: [{
          type: 'expression',
          priority: 1,
          formulae: [rule.formulae[0]],
          style: {
            fill: rule.style?.fill,
            font: rule.style?.font,
          },
        } as any],
      })
    })
  }

  const buf = await wb.xlsx.writeBuffer()
  return new Response(buf, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(file.fileName)}"`,
    },
  })
}