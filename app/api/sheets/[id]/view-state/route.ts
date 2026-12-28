import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

const MAX_PAYLOAD = 300000

function sanitize(input: any) {
  const payload: any = {}
  payload.query = String(input?.query || '').slice(0, 200)

  const filters: Record<string, string[]> = {}
  if (input?.filters && typeof input.filters === 'object') {
    Object.entries(input.filters).slice(0, 100).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        filters[String(key).slice(0, 64)] = value.slice(0, 3000).map(item => String(item).slice(0, 100))
      }
    })
  }
  payload.filters = filters

  const filterQuery: Record<string, string> = {}
  if (input?.filterQuery && typeof input.filterQuery === 'object') {
    Object.entries(input.filterQuery).slice(0, 50).forEach(([key, value]) => {
      const text = String(value ?? '').slice(0, 100)
      if (text.trim()) filterQuery[String(key).slice(0, 64)] = text
    })
  }
  payload.filterQuery = filterQuery

  const colors = (value: any) => Array.isArray(value) ? value.slice(0, 100).map(item => String(item).slice(0, 32)) : []
  payload.colorBg = colors(input?.colorBg)
  payload.colorFont = colors(input?.colorFont)
  payload.colorCol = input?.colorCol ? String(input.colorCol).slice(0, 64) : null
  payload.condText = String(input?.condText || '').slice(0, 200)
  payload.condMode = ['contains', 'eq', 'neq', 'gt', 'lt'].includes(input?.condMode) ? input.condMode : 'contains'
  payload.showYear = Boolean(input?.showYear)
  payload.yearCols = {}
  if (input?.yearCols && typeof input.yearCols === 'object') {
    Object.entries(input.yearCols).slice(0, 100).forEach(([key, value]) => {
      payload.yearCols[String(key).slice(0, 64)] = Boolean(value)
    })
  }
  payload.sortCol = input?.sortCol ? String(input.sortCol).slice(0, 64) : null
  payload.sortDir = input?.sortDir === 'desc' ? 'desc' : 'asc'
  return payload
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const sheetId = Number(params.id)
  if (!Number.isInteger(sheetId) || sheetId <= 0) return Response.json({ error: '参数错误' }, { status: 400 })

  const sheet = await prisma.excelSheet.findUnique({ where: { id: sheetId }, select: { id: true } })
  if (!sheet) return Response.json({ error: '工作表不存在' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const payload = sanitize(body?.payload)
  if (JSON.stringify(payload).length > MAX_PAYLOAD) {
    return Response.json({ error: '筛选条件过大' }, { status: 413 })
  }

  const state = await prisma.sheetViewState.upsert({
    where: { sheetId },
    update: { payload, updatedBy: user.id },
    create: { sheetId, payload, updatedBy: user.id },
  })
  return Response.json({ ok: true, updatedAt: state.updatedAt.getTime() })
}
