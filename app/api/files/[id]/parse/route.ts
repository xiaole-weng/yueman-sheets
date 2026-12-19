import { NextRequest } from 'next/server'
import ExcelJS from 'exceljs'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const file = await prisma.excelFile.findUnique({ where: { id } })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
  if (!file.data) return Response.json({ error: '缺少原文件' }, { status: 400 })

    const wb = new ExcelJS.Workbook()
    const buf = Buffer.from(new Uint8Array(file.data))
    await wb.xlsx.load(buf as any)

  const result: any[] = []

  for (let si = 0; si < wb.worksheets.length; si++) {
    const ws = wb.worksheets[si]
    const rowCount = ws.rowCount
    const colCount = ws.columnCount

    const headers: string[] = []
    const headerRow = ws.getRow(1)
    for (let c = 1; c <= colCount; c++) {
      const v = headerRow.getCell(c).value
      headers.push(v == null ? `列${c}` : String(v))
    }
    const columns = headers.map((label, idx) => ({ key: `col_${idx}`, label }))

    const rows: any[] = []
    for (let r = 2; r <= rowCount; r++) {
      const row = ws.getRow(r)
      const obj: Record<string, any> = {}
      for (let c = 1; c <= colCount; c++) {
        const v = row.getCell(c).value
        if (v && typeof v === 'object' && 'result' in (v as any)) obj[`col_${c - 1}`] = (v as any).result ?? ''
        else if (v && typeof v === 'object' && 'text' in (v as any)) obj[`col_${c - 1}`] = (v as any).text ?? ''
        else obj[`col_${c - 1}`] = v ?? ''
      }
      if (Object.values(obj).some(x => String(x ?? '').trim() !== '')) rows.push(obj)
    }

    const merges: string[] = []
    ;(ws as any).model?.merges?.forEach((m: string) => merges.push(m))

    const colWidths: Record<string, number> = {}
    for (let c = 1; c <= colCount; c++) {
      const w = ws.getColumn(c).width
      if (w) colWidths[`col_${c - 1}`] = w
    }

    const conditions: any[] = []
    ;(ws as any).conditionalFormattings?.forEach((cf: any) => {
      (cf.rules || []).forEach((rule: any) => {
        conditions.push({
          ref: cf.ref,
          type: rule.type,
          formulae: rule.formulae,
          style: rule.style,
        })
      })
    })

    const autoFilter = (ws as any).autoFilter ? { ref: (ws as any).autoFilter } : null

    const sheet = await prisma.excelSheet.create({
      data: {
        fileId: file.id,
        name: ws.name,
        columns,
        merges,
        colWidths,
        conditions,
        autoFilter,
        sortOrder: si,
      },
    })

    const data = rows.map(obj => ({ sheetId: sheet.id, data: obj }))
    if (data.length) {
      const chunk = 500
      for (let i = 0; i < data.length; i += chunk) {
        await prisma.excelRow.createMany({ data: data.slice(i, i + chunk) })
      }
    }

    result.push({ sheet: ws.name, rows: data.length })
  }

  await prisma.excelFile.update({ where: { id }, data: { parsed: true } })
  return Response.json({ ok: true, result })
}