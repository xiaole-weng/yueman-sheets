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
      _sum: { version: true },
      _count: { _all: true },
    }),
    prisma.sheetViewState.findUnique({ where: { sheetId } }),
    prisma.recordHistory.findFirst({
      where: { tableName: 'ExcelSheet', recordId: sheetId },
      orderBy: { id: 'desc' },
      select: { id: true },
    }),
  ])

  // 增量同步：取最近 120 秒内变化的行。不用“上次游标”，机器间时钟有偏差也不会漏行；
  // 窗口给足（一次请求慢的时候轮询间隔会被拉长），漏掉的行下次还能补回来，重复的行由前端按版本号忽略
  let changes: any[] = []
  let changesTruncated = false
  {
    const limit = 4000
    const list = await prisma.excelRow.findMany({
      where: { sheetId, updatedAt: { gte: new Date(Date.now() - 120_000) } },
      select: { id: true, rowIndex: true, data: true, version: true },
      orderBy: { updatedAt: 'asc' },
      take: limit + 1,
    })
    changesTruncated = list.length > limit
    changes = list.slice(0, limit)
  }

  // 筛选条件和年份设置对整个工作表生效，所有查看者共享并持久保存
  const dataVersion = `${agg._max.updatedAt ? agg._max.updatedAt.toISOString() : ''}|${agg._count._all}|${agg._sum.version ?? 0}`

  // 正在编辑的单元格内容：SSE 断线时这里也能把“对方正在打的字”带回来
  let drafts: any[] = []
  try {
    drafts = await prisma.sheetDraft.findMany({
      where: { sheetId },
      select: { rowId: true, colKey: true, value: true, updatedBy: true },
    })
  } catch {}

  return Response.json({
    viewers,
    me: { id: user.id, username: user.username, role: user.role },
    dataVersion,
    rowCount: agg._count._all,
    historyVersion: latestHistory?.id || 0,
    changes,
    changesTruncated,
    drafts,
    viewState: viewState
      ? { payload: viewState.payload, updatedBy: viewState.updatedBy, updatedAt: viewState.updatedAt.getTime() }
      : null,
  }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const sheetId = Number(params.id)
  if (!Number.isInteger(sheetId) || sheetId <= 0) return Response.json({ ok: true })

  await prisma.sheetPresence.deleteMany({ where: { sheetId, userId: user.id } })
  return Response.json({ ok: true })
}
