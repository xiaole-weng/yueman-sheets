import { NextRequest } from 'next/server'
import { getSession } from '@/lib/auth'
import { SignJWT } from 'jose'

const secret = new TextEncoder().encode(process.env.JWT_SECRET || 'dev-secret')

const TARGETS: Record<string, string> = {
  log: 'https://yueman-2026.fly.dev/sso',
  fee: 'https://yueman2026.fly.dev/sso',
}

export async function GET(req: NextRequest) {
  const to = req.nextUrl.searchParams.get('to') || ''
  const target = TARGETS[to]
  if (!target) return Response.json({ error: 'invalid target' }, { status: 400 })

  const user = await getSession()
  if (!user) {
    return new Response(null, { status: 302, headers: { Location: '/login' } })
  }

  const token = await new SignJWT({ id: user.id, username: user.username, role: user.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('5m')
    .sign(secret)

  return new Response(null, { status: 302, headers: { Location: `${target}?token=${encodeURIComponent(token)}` } })
}