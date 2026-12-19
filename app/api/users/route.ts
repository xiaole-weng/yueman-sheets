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
  const data: any = {}
  if (role) data.role = role
  if (typeof active === 'boolean') data.active = active
  if (password) data.passwordHash = await bcrypt.hash(String(password), 10)
  const updated = await prisma.user.update({ where: { id }, data })
  return Response.json({ user: { id: updated.id, username: updated.username, role: updated.role } })
}