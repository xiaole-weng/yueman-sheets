import { NextRequest } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'
import { registrationOpen, createSession } from '@/lib/auth'

const TEXT_ONLY = /^[\u4e00-\u9fa5A-Za-z]+$/

export async function POST(req: NextRequest) {
  if (!(await registrationOpen())) return Response.json({ error: '注册已关闭' }, { status: 403 })
  const { username, password } = await req.json()
  if (!username || !TEXT_ONLY.test(username)) return Response.json({ error: '账号只能使用文字' }, { status: 400 })
  if (!password) return Response.json({ error: '密码不能为空' }, { status: 400 })
  if (await prisma.user.findUnique({ where: { username } })) return Response.json({ error: '账号已存在' }, { status: 409 })
  const user = await prisma.user.create({ data: { username, passwordHash: await bcrypt.hash(String(password), 10), role: 'user' } })
  await createSession({ id: user.id, username: user.username, role: user.role })
  return Response.json({ ok: true })
}