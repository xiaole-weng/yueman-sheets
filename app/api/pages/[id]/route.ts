import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  if (!Number.isFinite(id)) {
    return Response.json({ error: '无效的页面 ID' }, { status: 400 })
  }

  const page = await prisma.sheetPage.findUnique({ where: { id } })
  if (!page) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role !== 'super_admin' && page.ownerId !== user.id) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!name) {
    return Response.json({ error: '页面名称不能为空' }, { status: 400 })
  }

  const updated = await prisma.sheetPage.update({ where: { id }, data: { name } })
  return Response.json({ page: updated })
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  if (!Number.isFinite(id)) {
    return Response.json({ error: '无效的页面 ID' }, { status: 400 })
  }

  const page = await prisma.sheetPage.findUnique({ where: { id } })
  if (!page) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role !== 'super_admin' && page.ownerId !== user.id) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }

  await prisma.sheetPage.delete({ where: { id } })
  return Response.json({ ok: true })
}