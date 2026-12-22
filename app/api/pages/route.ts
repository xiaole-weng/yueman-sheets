import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET() {
  const user = await requireUser()
  const where: any = {}
  if (user.role === 'user') where.ownerId = user.id
  const pages = await prisma.sheetPage.findMany({
    where,
    orderBy: { sortOrder: 'asc' },
  })
  return Response.json({ pages })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const { name } = await req.json()
  if (!name) return Response.json({ error: '页面名不能为空' }, { status: 400 })
  const max = await prisma.sheetPage.aggregate({ _max: { sortOrder: true } })
  const page = await prisma.sheetPage.create({
    data: {
      ownerId: user.role === 'user' ? user.id : null,
      name,
      sortOrder: (max._max.sortOrder ?? 0) + 1,
    },
  })
  return Response.json({ page })
}