import { NextRequest } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET() {
  const user = await requireUser()
  if (user.role !== 'super_admin') return Response.json({ error: '无权限' }, { status: 403 })
  const users = await prisma.user.findMany({
    select: { id: true, username: true, role: true, active: true, createdAt: true },
    orderBy: { id: 'asc' },
  })
  return Response.json({ users })
}

export async function PATCH(req: NextRequest) {
  const user = await requireUser()
  if (user.role !== 'super_admin') return Response.json({ error: '无权限' }, { status: 403 })
  const { id, role, password, active } = await req.json()
  const targetId = Number(id)
  if (!Number.isInteger(targetId) || targetId <= 0) return Response.json({ error: '用户 ID 无效' }, { status: 400 })
  const target = await prisma.user.findUnique({ where: { id: targetId } })
  if (!target) return Response.json({ error: '用户不存在' }, { status: 404 })
  if (typeof active === 'boolean' && !active && target.role === 'super_admin') {
    return Response.json({ error: '超级管理员不能停用' }, { status: 400 })
  }
  const data: any = {}
  if (role) data.role = role
  if (typeof active === 'boolean') data.active = active
  if (password) data.passwordHash = await bcrypt.hash(String(password), 10)
  const updated = await prisma.user.update({ where: { id: targetId }, data })
  return Response.json({ user: { id: updated.id, username: updated.username, role: updated.role } })
}

export async function DELETE(req: NextRequest) {
  const user = await requireUser()
  if (user.role !== 'super_admin') return Response.json({ error: '无权限' }, { status: 403 })
  const id = Number(req.nextUrl.searchParams.get('id'))
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: '用户 ID 无效' }, { status: 400 })
  if (id === user.id) return Response.json({ error: '不能删除当前登录账号' }, { status: 400 })
  const target = await prisma.user.findUnique({ where: { id } })
  if (!target) return Response.json({ error: '用户不存在' }, { status: 404 })
  if (target.role === 'super_admin') return Response.json({ error: '不能删除超级管理员账号' }, { status: 400 })

  // 软删除该用户的文件，并清理在线状态；账号本身直接删除
  await prisma.sheetPresence.deleteMany({ where: { userId: id } })
  await prisma.excelFile.updateMany({ where: { ownerId: id, deletedAt: null }, data: { deletedAt: new Date() } })
  await prisma.user.delete({ where: { id } })
  return Response.json({ ok: true })
}