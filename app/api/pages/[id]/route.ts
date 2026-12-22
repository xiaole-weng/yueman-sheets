import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const page = await prisma.sheetPage.findUnique({ where: { id } })
  if (!page) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role !== 'super_admin' && page.ownerId !== user.id) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }
  const { name } = await req.json()
  const updated = await prisma.sheetPage.update({ where: { id }, data: { name } })
  return Response.json({ page: updated })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const page = await prisma.sheetPage.findUnique({ where: { id } })
  if (!page) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role !== 'super_admin' && page.ownerId !== user.id) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }
  await prisma.sheetPage.delete({ where: { id } })
  return Response.json({ ok: true })
}