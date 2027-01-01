import { createSession, getSession } from '@/lib/auth'

// 登录态续期：用户在页面上有真实操作时调用，重新签发 12 小时有效的令牌。
// 不做续期的话令牌是从登录那一刻固定算 12 小时，正在干活也会被踢；续期后变成“12 小时无操作才过期”。
export async function POST() {
  const user = await getSession()
  if (!user) return Response.json({ error: '未登录' }, { status: 401 })
  await createSession(user)
  return Response.json({ ok: true })
}
