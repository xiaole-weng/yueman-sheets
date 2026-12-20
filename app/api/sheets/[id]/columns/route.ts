import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const sheet = await prisma.excelSheet.findUnique({ where: { id }, include: { file: true } })
  if (!sheet) return Response.json({ error: '不存在' }, { status: 404 })
  if (!canEdit(user, sheet.file.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  const body = await req.json()
  const columns = body.columns ?? sheet.columns
  const updated = await prisma.excelSheet.update({ where: { id }, data: { columns } })
  return Response.json({ sheet: updated })
}