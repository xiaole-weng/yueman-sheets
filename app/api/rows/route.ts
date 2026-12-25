import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  await requireUser()
  const sheetId = Number(req.nextUrl.searchParams.get('sheetId'))
  const offset = Number(req.nextUrl.searchParams.get('offset') || 0)
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 1000), 5000)
  if (!Number.isFinite(sheetId) || sheetId <= 0) return Response.json({ rows: [], total: 0 })

  const [rows, total] = await Promise.all([
    prisma.excelRow.findMany({
      where: { sheetId },
      orderBy: { rowIndex: 'asc' },
      skip: offset,
      take: limit,
    }),
    prisma.excelRow.count({ where: { sheetId } }),
  ])

  return Response.json({ rows, total }, {
    headers: {
      'Cache-Control': 'private, max-age=5, stale-while-revalidate=30',
    },
  })
}