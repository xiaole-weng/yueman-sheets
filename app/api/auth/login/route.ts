import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import bcrypt from 'bcryptjs'
import { createSession } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const { username, password } = await req.json().catch(() => ({}))

  if (!username || !password) {
    return Response.json({ error: '用户名和密码不能为空' }, { status: 400 })
  }

  const user = await prisma.user.findUnique({ where: { username: String(username) } })
  if (!user) {
    return Response.json({ error: '用户名或密码错误' }, { status: 401 })
  }

  if (!user.active) {
    return Response.json({ error: '账号已被锁定，请联系超级管理员解锁' }, { status: 403 })
  }

  const ok = await bcrypt.compare(String(password), user.passwordHash)
  if (!ok) {
    const next = (user.failedAttempts ?? 0) + 1
    if (next >= 3) {
      await prisma.user.update({
        where: { id: user.id },
        data: { active: false, failedAttempts: next },
      })
      return Response.json({ error: '连续错误 3 次，账号已锁定，请联系超级管理员解锁' }, { status: 403 })
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { failedAttempts: next },
    })
    return Response.json({ error: `用户名或密码错误（已错 ${next}/3 次）` }, { status: 401 })
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedAttempts: 0 },
  })

  // 👇 关键：写 wb_session cookie，登录后页面才能拿到用户
  await createSession({ id: user.id, username: user.username, role: user.role })

  return Response.json({ ok: true, role: user.role })
}