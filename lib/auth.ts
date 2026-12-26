import { SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'
import { prisma } from './db'

const secret = new TextEncoder().encode(process.env.JWT_SECRET || 'yueman-sso-2026-secret')
const COOKIE = 'wb_session'

export type SessionUser = { id: number; username: string; role: string }

export async function createSession(user: SessionUser) {
  const token = await new SignJWT(user)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('12h')
    .sign(secret)

  // 不设置 maxAge → 浏览器会话 cookie，关闭浏览器即失效
  cookies().set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  })
}

export async function getSession(): Promise<SessionUser | null> {
  const token = cookies().get(COOKIE)?.value
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secret)
    return {
      id: payload.id as number,
      username: payload.username as string,
      role: payload.role as string,
    }
  } catch {
    return null
  }
}

export async function requireUser() {
  const u = await getSession()
  if (!u) throw new Response('未登录', { status: 401 })
  return u
}

export function canEdit(user: SessionUser, ownerId?: number | null) {
  if (user.role === 'super_admin') return true
  return ownerId === user.id
}

export async function registrationOpen() {
  const s = await prisma.appSetting.findUnique({ where: { key: 'registration_open' } })
  return s?.value === 'true'
}