import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

function isAdmin(role: string) {
  return role === 'admin' || role === 'super_admin'
}

// 当前有效公告 + 我是否已确认 + （管理员）已确认的用户名名单
export async function GET() {
  const user = await requireUser()
  const current = await prisma.announcement.findFirst({
    where: { active: true },
    orderBy: { id: 'desc' },
    select: { id: true, content: true, createdBy: true, createdAt: true },
  })
  if (!current) return Response.json({ announcement: null, acked: true, acks: [], total: 0 })

  const [myAck, acks, total] = await Promise.all([
    prisma.announcementAck.findUnique({
      where: { announcementId_userId: { announcementId: current.id, userId: user.id } },
      select: { id: true },
    }),
    isAdmin(user.role)
      ? prisma.announcementAck.findMany({
        where: { announcementId: current.id },
        orderBy: { ackAt: 'asc' },
        select: { username: true, ackAt: true },
      })
      : Promise.resolve([]),
    isAdmin(user.role) ? prisma.user.count({ where: { active: true } }) : Promise.resolve(0),
  ])

  return Response.json({
    announcement: { id: current.id, content: current.content, createdAt: current.createdAt },
    acked: Boolean(myAck),
    acks,
    total,
  }, { headers: { 'Cache-Control': 'no-store' } })
}

// 发布公告：新公告生效后旧公告自动失效，所有用户都会重新看到
export async function POST(req: NextRequest) {
  const user = await requireUser()
  if (!isAdmin(user.role)) return Response.json({ error: '仅管理员可发布公告' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const content = String(body?.content || '').trim()
  if (!content) return Response.json({ error: '公告内容不能为空' }, { status: 400 })

  await prisma.announcement.updateMany({ where: { active: true }, data: { active: false } })
  const announcement = await prisma.announcement.create({
    data: { content: content.slice(0, 2000), createdBy: user.id, active: true },
    select: { id: true, content: true, createdAt: true },
  })
  return Response.json({ announcement })
}

// 删除（撤销）公告：删除后所有用户都不再看到，确认名单也一并清掉
export async function DELETE(req: NextRequest) {
  const user = await requireUser()
  if (!isAdmin(user.role)) return Response.json({ error: '仅管理员可删除公告' }, { status: 403 })
  const id = Number(req.nextUrl.searchParams.get('id'))
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: '公告 ID 无效' }, { status: 400 })
  await prisma.announcement.deleteMany({ where: { id } })
  return Response.json({ ok: true })
}
