import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const STALE_MS = 45_000
// 推送间隔。每个查询都走索引，并且同一个连接串行执行；过低会把数据库连接池打爆，
// 导致保存/编辑同步全部超时（线上已出现过）。
const TICK_MS = 350

// SSE 推送：数据、在线状态、共享筛选一旦变化立即推给浏览器，替代 2 秒轮询
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  // 与 /live 同理：断线重连时浏览器会反复请求这个接口，未登录必须正常返回 401，
  // 不能抛异常，否则每次重连都会在服务端日志里留下一条错误
  const user = await getSession()
  if (!user) return new Response('未登录', { status: 401 })
  const sheetId = Number(params.id)
  if (!Number.isInteger(sheetId) || sheetId <= 0) return new Response('bad request', { status: 400 })
  const sheet = await prisma.excelSheet.findUnique({ where: { id: sheetId }, select: { id: true } })
  if (!sheet) return new Response('not found', { status: 404 })

  const encoder = new TextEncoder()
  let closed = false
  let tickTimer: ReturnType<typeof setInterval> | null = null
  let beatTimer: ReturnType<typeof setInterval> | null = null

  const stream = new ReadableStream({
    start(controller) {
      const stopTimers = () => {
        if (tickTimer) clearInterval(tickTimer)
        if (beatTimer) clearInterval(beatTimer)
        tickTimer = null
        beatTimer = null
      }

      const send = (event: string, data: any) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          // 连接已经断开（浏览器崩溃/切网/关标签页）：立刻停止这个连接的所有轮询，
          // 否则僵尸连接会一直查数据库，最后把连接池和数据库拖死
          closed = true
          stopTimers()
        }
      }

      let lastRowChangeAt = 0
      let lastHistoryId = 0
      let lastViewAt = 0
      let lastDraftSig = ''
      let rowCount = -1
      let ticks = 0
      let busy = false

      const tick = async () => {
        if (closed || busy) return
        busy = true
        ticks += 1
        try {
          // 首次推送：让客户端完整拉一次数据（断线重连也会走这里）
          if (ticks === 1) {
            lastRowChangeAt = 0
            send('rows', { initial: true, changes: [], changesTruncated: false })
          }

          // 在线状态：每 10 秒左右更新一次即可，不用每个 tick 都查
          if (ticks === 1 || ticks % 30 === 0) {
            try {
              const now = new Date()
              await prisma.sheetPresence.upsert({
                where: { sheetId_userId: { sheetId, userId: user.id } },
                update: { username: user.username, role: user.role, lastSeen: now },
                create: { sheetId, userId: user.id, username: user.username, role: user.role },
              })
              await prisma.sheetPresence.deleteMany({ where: { sheetId, lastSeen: { lt: new Date(now.getTime() - STALE_MS) } } })
              const viewers = await prisma.sheetPresence.findMany({
                where: { sheetId, lastSeen: { gte: new Date(now.getTime() - STALE_MS) } },
                select: { userId: true, username: true, role: true },
                orderBy: { lastSeen: 'desc' },
              })
              send('presence', { viewers, me: { id: user.id, username: user.username, role: user.role } })
            } catch {}
          }

          // 数据变更：只按 (sheetId, updatedAt) 索引取最新一行的时间，只有真的有人改过才去取内容，
          // 不再每个 tick 做全表聚合，避免把连接池占满
          try {
            const newest = await prisma.excelRow.findFirst({
              where: { sheetId },
              orderBy: { updatedAt: 'desc' },
              select: { updatedAt: true },
            })
            const newestAt = newest?.updatedAt ? newest.updatedAt.getTime() : 0
            if (ticks === 1) {
              // 首次连上：只记下时间点，数据由 initial 事件触发客户端全量拉取
              lastRowChangeAt = newestAt
            } else if (newestAt > lastRowChangeAt) {
              // 先查、查成功再把游标推进：以前是先推进再查，查库偶发超时（这台库经常要好几秒）
              // 就会把这一次的改动永久跳过，别人那边表现为“实时同步没生效”
              const changes = await prisma.excelRow.findMany({
                where: { sheetId, updatedAt: { gte: new Date(newestAt - 3000) } },
                select: { id: true, rowIndex: true, data: true, version: true },
                orderBy: { rowIndex: 'asc' },
                take: 500,
              })
              lastRowChangeAt = newestAt
              send('rows', {
                initial: false,
                changes,
                changesTruncated: changes.length >= 3000,
              })

              // 撤销/重做是批量回滚，个别端可能因为版本号判断没跟上，这里让所有端重新拉一次数据
              try {
                const hist = await prisma.recordHistory.findFirst({
                  where: { tableName: 'ExcelSheet', recordId: sheetId },
                  orderBy: { id: 'desc' },
                  select: { id: true, reason: true },
                })
                if (hist) {
                  if (lastHistoryId && hist.id !== lastHistoryId
                    && (hist.reason === 'undo' || hist.reason === 'redo' || hist.reason === 'restore')) {
                    send('rows', { initial: true, changes: [], changesTruncated: false })
                  }
                  lastHistoryId = hist.id
                }
              } catch {}
            }
          } catch {}

          // 行数：降低频率，用于发现别人删除/撤销了行
          if (ticks % 8 === 0) {
            try {
              const count = await prisma.excelRow.count({ where: { sheetId } })
              if (count !== rowCount) {
                rowCount = count
                send('rows', { initial: false, changes: [], rowCount: count })
              }
            } catch {}
          }

          // 共享筛选
          if (ticks % 3 === 0) {
            try {
              const viewState = await prisma.sheetViewState.findUnique({ where: { sheetId } })
              if (viewState && viewState.updatedAt.getTime() !== lastViewAt) {
                lastViewAt = viewState.updatedAt.getTime()
                send('view', { payload: viewState.payload, updatedBy: viewState.updatedBy, updatedAt: lastViewAt })
              }
            } catch {}
          }

          // 正在编辑的单元格内容：有人边打字边同步，别人（含管理员）就能实时看到
          if (ticks % 3 === 0) {
            try {
              const drafts = await prisma.sheetDraft.findMany({
                where: { sheetId },
                select: { rowId: true, colKey: true, value: true, updatedBy: true },
              })
              const sig = JSON.stringify(drafts)
              if (sig !== lastDraftSig) {
                lastDraftSig = sig
                send('drafts', { drafts })
              }
            } catch {}
          }

          // 定期清理超时的“编辑中”文字（关页面/断线的人不会回调清理）
          if (ticks % 30 === 0) {
            try {
              await prisma.sheetDraft.deleteMany({ where: { sheetId, updatedAt: { lt: new Date(Date.now() - 60_000) } } })
            } catch {}
          }
        } finally {
          busy = false
        }
      }

      void tick()
      tickTimer = setInterval(() => { void tick() }, TICK_MS)
      // 心跳 5 秒一次：客户端靠它判断这条长连接是否已经“静默挂死”，太稀会拖慢自动重连
      beatTimer = setInterval(() => send('ping', { t: Date.now() }), 5000)

      const stop = () => {
        closed = true
        if (tickTimer) clearInterval(tickTimer)
        if (beatTimer) clearInterval(beatTimer)
        try { controller.close() } catch {}
      }
      req.signal.addEventListener('abort', stop)
    },
    cancel() {
      closed = true
      if (tickTimer) clearInterval(tickTimer)
      if (beatTimer) clearInterval(beatTimer)
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
