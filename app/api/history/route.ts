import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  await requireUser()
  const table = req.nextUrl.searchParams.get('table') || 'ExcelRow'
  const recordId = Number(req.nextUrl.searchParams.get('recordId'))
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 1000), 2000)
  if (!Number.isFinite(recordId) || recordId <= 0) return Response.json({ list: [] })
  const list = await prisma.recordHistory.findMany({
    where: { tableName: table, recordId },
    orderBy: { changedAt: 'desc' },
    take: limit,
    select: {
      id: true,
      tableName: true,
      recordId: true,
      changedBy: true,
      changedAt: true,
      reason: true,
      snapshot: true,
    },
  })
  const userIds = Array.from(new Set(list.map(item => item.changedBy).filter((id): id is number => Number.isFinite(id))))
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, username: true } })
    : []
  const names = new Map(users.map(item => [item.id, item.username]))
  return Response.json({
    list: list.map(item => ({ ...item, changedByName: item.changedBy ? names.get(item.changedBy) || `用户 ${item.changedBy}` : '系统' })),
  })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const body = await req.json().catch(() => ({}))
  const tableName = body?.tableName
  const recordId = Number(body?.recordId)
  if (!tableName || !Number.isFinite(recordId)) {
    return Response.json({ error: '参数缺失' }, { status: 400 })
  }
  const created = await prisma.recordHistory.create({
    data: {
      tableName: String(tableName),
      recordId,
      snapshot: (body?.snapshot ?? {}) as any,
      changedBy: user.id,
      reason: String(body?.reason || 'event'),
    },
  })
  return Response.json({ ok: true, id: created.id })
}