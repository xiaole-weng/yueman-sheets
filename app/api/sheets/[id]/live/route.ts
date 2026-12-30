import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { getSession } from '@/lib/auth'

const STALE_MS = 45_000

async function findSheet(sheetId: number) {
  return prisma.excelSheet.findUnique({
    where: { id: sheetId },
    select: { id: true, file: { select: { ownerId: true } } },
  })
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  // 未登录直接返回 401（而不是抛异常）：这两个接口每 1~2 秒就被调用一次，
  // 抛异常会让 Next 把每次 401 当成错误打印，日志被刷满
  const user = await getSession()
  if (!user) return new Response('未登录', { status: 401 })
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

  const [viewers, newest, rowTotal, viewState, latestHistory] = await Promise.all([
    prisma.sheetPresence.findMany({
      where: { sheetId, lastSeen: { gte: cutoff } },
      select: { userId: true, username: true, role: true },
      orderBy: { lastSeen: 'desc' },
    }),
    // 只取最新一行的更新时间：走 (sheetId, updatedAt) 索引，不再做 _sum(version) 这种全表扫描
    prisma.excelRow.findFirst({
      where: { sheetId },
      orderBy: { updatedAt: 'desc' },
      select: { updatedAt: true },
    }),
    prisma.excelRow.count({ where: { sheetId } }),
    prisma.sheetViewState.findUnique({ where: { sheetId } }),
    prisma.recordHistory.findFirst({
      where: { tableName: 'ExcelSheet', recordId: sheetId },
      orderBy: { id: 'desc' },
      select: { id: true },
    }),
  ])

  const newestAt = newest?.updatedAt ? newest.updatedAt.getTime() : 0

  // 增量同步：客户端带上上次拿到的更新时间点。库里没有更新的行时直接跳过取内容，
  // 这样没人改动的时候每次轮询只有一条索引查询，不会把数据库占满、拖慢别人正在收的推送
  const sinceParam = req.nextUrl.searchParams.get('since') || ''
  const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN
  let changes: any[] = []
  let changesTruncated = false
  if (!Number.isFinite(sinceMs) || newestAt > sinceMs) {
    const limit = 4000
    const from = Number.isFinite(sinceMs) ? new Date(sinceMs - 1500) : new Date(now.getTime() - 30_000)
    const list = await prisma.excelRow.findMany({
      where: { sheetId, updatedAt: { gte: from } },
      select: { id: true, rowIndex: true, data: true, version: true },
      orderBy: { updatedAt: 'asc' },
      take: limit + 1,
    })
    changesTruncated = list.length > limit
    changes = list.slice(0, limit)
  }

  // 筛选条件和年份设置对整个工作表生效，所有查看者共享并持久保存
  const dataVersion = `${newest?.updatedAt ? newest.updatedAt.toISOString() : ''}|${rowTotal}`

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
    rowCount: rowTotal,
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
  const user = await getSession()
  if (!user) return new Response('未登录', { status: 401 })
  const sheetId = Number(params.id)
  if (!Number.isInteger(sheetId) || sheetId <= 0) return Response.json({ ok: true })

  await prisma.sheetPresence.deleteMany({ where: { sheetId, userId: user.id } })
  return Response.json({ ok: true })
}
