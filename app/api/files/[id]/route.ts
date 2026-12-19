import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const file = await prisma.excelFile.findUnique({
    where: { id },
    select: {
      id: true, ownerId: true, fileName: true, fileType: true, size: true,
      parsed: true, parseStatus: true, parseError: true, deletedAt: true,
      sheets: { orderBy: { sortOrder: 'asc' } },
    },
  })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
  return Response.json({ file })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const file = await prisma.excelFile.findUnique({ where: { id } })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (!canEdit(user, file.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })
  await prisma.excelFile.update({ where: { id }, data: { deletedAt: new Date() } })
  return Response.json({ ok: true })
}