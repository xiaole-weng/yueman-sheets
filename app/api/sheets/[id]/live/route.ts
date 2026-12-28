import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

const STALE_MS = 45_000

async function findSheet(sheetId: number) {
  return prisma.excelSheet.findUnique({
    where: { id: sheetId },
    select: { id: true, file: { select: { ownerId: true } } },
  })
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const sheetId = Number(params.id)
  if (!Number.isInteger(sheetId) || sheetId <= 0) return Response.json({ error: '参数错误' }, { status: 400 })

  const sheet = await findSheet(sheetId)
  if (!sheet) return Response.json({ error: '工作表不存在' }, { status: 404 })

  const now = new Date()
  const cutoff = new Date(now.getTime() - STALE_MS)

  await prisma.sheetPresence.upsert({
    where: { sheetId_userId: { sheetId, userId: user.id } },
    update: { username: user.username, role: user.role, lastSeen: now },
    create: { sheetId, userId: user.id, username: user.username, role: user.role },
  })
  await prisma.sheetPresence.deleteMany({ where: { sheetId, lastSeen: { lt: cutoff } } })

  const [viewers, agg, viewState, latestHistory] = await Promise.all([
    prisma.sheetPresence.findMany({
      where: { sheetId, lastSeen: { gte: cutoff } },
      select: { userId: true, username: true, role: true },
      orderBy: { lastSeen: 'desc' },
    }),
    prisma.excelRow.aggregate({
      where: { sheetId },
      _max: { updatedAt: true },
      _count: { _all: true },
    }),
    prisma.sheetViewState.findUnique({ where: { sheetId } }),
    prisma.recordHistory.findFirst({
      where: { tableName: 'ExcelSheet', recordId: sheetId },
      orderBy: { id: 'desc' },
      select: { id: true },
    }),
  ])

  // 增量同步：只返回上次同步后发生变化的行
  let changes: any[] = []
  let changesTruncated = false
  const sinceParam = req.nextUrl.searchParams.get('since')
  if (sinceParam) {
    const since = new Date(sinceParam)
    if (!Number.isNaN(since.getTime())) {
      const limit = 4000
      const list = await prisma.excelRow.findMany({
        where: { sheetId, updatedAt: { gte: since } },
        select: { id: true, rowIndex: true, data: true, version: true },
        orderBy: { updatedAt: 'asc' },
        take: limit + 1,
      })
      changesTruncated = list.length > limit
      changes = list.slice(0, limit)
    }
  }

  // 管理员全部离开后释放共享视图，用户恢复自己的筛选
  const hasAdminViewer = viewers.some(v => v.role === 'admin' || v.role === 'super_admin')
  if (!hasAdminViewer && viewState) {
    await prisma.sheetViewState.deleteMany({ where: { sheetId } })
  }

  const dataVersion = `${agg._max.updatedAt ? agg._max.updatedAt.toISOString() : ''}|${agg._count._all}`

  return Response.json({
    viewers,
    me: { id: user.id, username: user.username, role: user.role },
    dataVersion,
    rowCount: agg._count._all,
    historyVersion: latestHistory?.id || 0,
    changes,
    changesTruncated,
    viewState: viewState && hasAdminViewer
      ? { payload: viewState.payload, updatedBy: viewState.updatedBy, updatedAt: viewState.updatedAt.getTime() }
      : null,
  }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const sheetId = Number(params.id)
  if (!Number.isInteger(sheetId) || sheetId <= 0) return Response.json({ ok: true })

  await prisma.sheetPresence.deleteMany({ where: { sheetId, userId: user.id } })
  const adminCount = await prisma.sheetPresence.count({
    where: { sheetId, role: { in: ['admin', 'super_admin'] }, lastSeen: { gte: new Date(Date.now() - STALE_MS) } },
  })
  if (adminCount === 0) await prisma.sheetViewState.deleteMany({ where: { sheetId } })
  return Response.json({ ok: true })
}
