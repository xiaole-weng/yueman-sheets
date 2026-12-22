import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  await requireUser()
  const table = req.nextUrl.searchParams.get('table') || 'ExcelRow'
  const recordId = Number(req.nextUrl.searchParams.get('recordId'))
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 50), 100)

  if (!Number.isFinite(recordId)) {
    return Response.json({ list: [] })
  }

  const where: any = { tableName: table }
  // recordId 0 表示查 sheet 级历史（如 clear-all）
  if (recordId > 0) where.recordId = recordId

  const list = await prisma.recordHistory.findMany({
    where,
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