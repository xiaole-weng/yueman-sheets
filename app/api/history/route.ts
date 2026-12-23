import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  await requireUser()
  const table = req.nextUrl.searchParams.get('table') || 'ExcelRow'
  const recordId = Number(req.nextUrl.searchParams.get('recordId'))
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 200), 500)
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
    },
  })
  return Response.json({ list })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const { tableName, recordId, reason } = await req.json().catch(() => ({}))
  if (!tableName || !recordId) return Response.json({ error: '参数缺失' }, { status: 400 })
  await prisma.recordHistory.create({
    data: {
      tableName: String(tableName),
      recordId: Number(recordId),
      snapshot: {} as any,
      changedBy: user.id,
      reason: String(reason || 'event'),
    },
  })
  return Response.json({ ok: true })
}