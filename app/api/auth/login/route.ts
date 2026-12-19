import { NextRequest } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'
import { createSession } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const { username, password } = await req.json()
  const user = await prisma.user.findUnique({ where: { username } })
  if (!user || !user.active) return Response.json({ error: '账号或密码错误' }, { status: 401 })
  if (!(await bcrypt.compare(String(password), user.passwordHash))) return Response.json({ error: '账号或密码错误' }, { status: 401 })
  await createSession({ id: user.id, username: user.username, role: user.role })
  return Response.json({ ok: true, role: user.role })
}