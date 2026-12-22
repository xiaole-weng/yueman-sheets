import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const user = await requireUser()
  const table = req.nextUrl.searchParams.get('table') || 'Customer'
  const recordId = Number(req.nextUrl.searchParams.get('recordId'))
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 50), 100)

  if (!Number.isFinite(recordId) || recordId <= 0) {
    return Response.json({ list: [] })
  }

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