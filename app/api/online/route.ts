import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

// 60 秒内没有心跳就算离线（心跳 20 秒一次，容忍后台标签页被节流）
const STALE_MS = 60_000

// 心跳：打开页面期间定时上报，首页据此显示在线用户
export async function POST() {
  const user = await requireUser()
  const now = new Date()
  try {
    await prisma.appPresence.upsert({
      where: { userId: user.id },
      update: { username: user.username, role: user.role, lastSeen: now },
      create: { userId: user.id, username: user.username, role: user.role },
    })
    // 顺手清掉很久没心跳的脏数据
    await prisma.appPresence.deleteMany({ where: { lastSeen: { lt: new Date(now.getTime() - 10 * 60_000) } } })
  } catch {}
  return Response.json({ ok: true })
}

export async function GET() {
  await requireUser()
  const cutoff = new Date(Date.now() - STALE_MS)
  const users = await prisma.appPresence.findMany({
    where: { lastSeen: { gte: cutoff } },
    orderBy: { lastSeen: 'desc' },
    select: { userId: true, username: true, role: true, lastSeen: true },
  })
  return Response.json({ users }, { headers: { 'Cache-Control': 'no-store' } })
}

// 关页面/退出时立刻下线
export async function DELETE() {
  const user = await requireUser()
  try {
    await prisma.appPresence.deleteMany({ where: { userId: user.id } })
  } catch {}
  return Response.json({ ok: true })
}
