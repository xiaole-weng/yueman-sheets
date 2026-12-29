import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const STALE_MS = 45_000
// 推送间隔：对方改一格约 0.12 秒即可看到（原 0.4 秒太慢）
const TICK_MS = 120

// SSE 推送：数据、在线状态、共享筛选一旦变化立即推给浏览器，替代 2 秒轮询
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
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
      const send = (event: string, data: any) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {}
      }

      let lastVersion = ''
      let lastViewAt = 0
      let lastDraftVersion = ''
      let ticks = 0

      const tick = async () => {
        if (closed) return
        ticks += 1
        // 在线状态
        try {
          if (ticks === 1 || ticks % 40 === 0) {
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
            send('presence', {
              viewers,
              me: { id: user.id, username: user.username, role: user.role },
            })
          }
        } catch {}

        // 数据版本：用行数 + 版本号总和 + 最新更新时间一起判断，任何一次保存都一定会被发现
        try {
          const agg = await prisma.excelRow.aggregate({
            where: { sheetId },
            _max: { updatedAt: true },
            _sum: { version: true },
            _count: { _all: true },
          })
          const sum = Number(agg._sum.version || 0)
          const version = `${agg._max.updatedAt ? agg._max.updatedAt.toISOString() : ''}|${agg._count._all}|${sum}`
          if (version !== lastVersion) {
            const initial = lastVersion === ''
            let changes: any[] = []
            if (!initial) {
              // 用“最近 5 秒”的时间窗取变更：不依赖服务器游标，机器间时钟有偏差也不会漏推送；
              // 同一行会被重复带上，前端按版本号自动忽略，不会闪烁
              changes = await prisma.excelRow.findMany({
                where: { sheetId, updatedAt: { gte: new Date(Date.now() - 5000) } },
                select: { id: true, rowIndex: true, data: true, version: true },
                orderBy: { rowIndex: 'asc' },
                take: 3000,
              })
            }
            lastVersion = version
            send('rows', {
              initial,
              dataVersion: version,
              rowCount: agg._count._all,
              changes,
              changesTruncated: changes.length >= 3000,
            })
          }
        } catch {}

        // 共享筛选（失败不影响上面已经推送的数据）
        try {
          const viewState = await prisma.sheetViewState.findUnique({ where: { sheetId } })
          if (viewState && viewState.updatedAt.getTime() !== lastViewAt) {
            lastViewAt = viewState.updatedAt.getTime()
            send('view', {
              payload: viewState.payload,
              updatedBy: viewState.updatedBy,
              updatedAt: lastViewAt,
            })
          }
        } catch {}

        // 正在编辑的单元格内容：有人边打字边同步，别人（含管理员）就能实时看到。
        // 单独 try，任何异常都不会影响上面的数据推送。
        try {
          const draftAgg = await prisma.sheetDraft.aggregate({
            where: { sheetId },
            _max: { updatedAt: true },
            _count: { _all: true },
          })
          const draftVersion = `${draftAgg._max.updatedAt ? draftAgg._max.updatedAt.getTime() : 0}|${draftAgg._count._all}`
          if (draftVersion !== lastDraftVersion) {
            lastDraftVersion = draftVersion
            const drafts = await prisma.sheetDraft.findMany({
              where: { sheetId },
              select: { rowId: true, colKey: true, value: true, updatedBy: true },
            })
            send('drafts', { drafts })
          }
        } catch {}

        // 定期清理超时的“编辑中”文字（关页面/断线的人不会回调清理）
        if (ticks % 40 === 0) {
          try {
            await prisma.sheetDraft.deleteMany({
              where: { sheetId, updatedAt: { lt: new Date(Date.now() - 60_000) } },
            })
          } catch {}
        }
      }

      void tick()
      tickTimer = setInterval(() => { void tick() }, TICK_MS)
      beatTimer = setInterval(() => send('ping', { t: Date.now() }), 15000)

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
