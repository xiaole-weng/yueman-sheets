import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

// 用户点“确定”：记下用户名和确认时间，之后这条公告不再弹给该用户
export async function POST(req: NextRequest) {
  const user = await requireUser()
  const body = await req.json().catch(() => ({}))
  const id = Number(body?.id)
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: '参数错误' }, { status: 400 })

  const item = await prisma.announcement.findFirst({ where: { id, active: true }, select: { id: true } })
  if (!item) return Response.json({ ok: true })

  await prisma.announcementAck.upsert({
    where: { announcementId_userId: { announcementId: id, userId: user.id } },
    update: { username: user.username, ackAt: new Date() },
    create: { announcementId: id, userId: user.id, username: user.username },
  })
  return Response.json({ ok: true })
}
