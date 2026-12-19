import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, registrationOpen } from '@/lib/auth'

export async function GET() { return Response.json({ open: await registrationOpen() }) }

export async function PATCH(req: NextRequest) {
  const u = await requireUser()
  if (u.role !== 'super_admin') return Response.json({ error: '无权限' }, { status: 403 })
  const { open } = await req.json()
  await prisma.appSetting.upsert({
    where: { key: 'registration_open' }, update: { value: String(!!open) },
    create: { key: 'registration_open', value: String(!!open) },
  })
  return Response.json({ ok: true })
}