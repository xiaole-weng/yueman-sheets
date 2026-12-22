import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const user = await requireUser()
  const sheetId = Number(req.nextUrl.searchParams.get('sheetId'))
  const table = req.nextUrl.searchParams.get('table') || 'Customer'
  const list = await prisma.recordHistory.findMany({
    where: { tableName: table },
    orderBy: { changedAt: 'desc' },
    take: 50,
  })
  return Response.json({ list })
}