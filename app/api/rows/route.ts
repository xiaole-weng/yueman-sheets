import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const user = await requireUser()
  const sheetId = Number(req.nextUrl.searchParams.get('sheetId'))
  const offset = Number(req.nextUrl.searchParams.get('offset') || 0)
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 100000), 200000)
  if (!sheetId) return Response.json({ rows: [], total: 0 })

  const sheet = await prisma.excelSheet.findUnique({ where: { id: sheetId }, include: { file: true } })
  if (!sheet) return Response.json({ rows: [], total: 0 })
  if (user.role === 'user' && sheet.file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })

  const [rows, total] = await Promise.all([
    prisma.excelRow.findMany({
      where: { sheetId },
      orderBy: { rowIndex: 'asc' },
      skip: offset,
      take: limit,
    }),
    prisma.excelRow.count({ where: { sheetId } }),
  ])
  return Response.json({ rows, total })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const { sheetId, data } = await req.json()
  const sheet = await prisma.excelSheet.findUnique({ where: { id: sheetId }, include: { file: true } })
  if (!sheet) return Response.json({ error: 'sheet 不存在' }, { status: 404 })
  if (user.role === 'user' && sheet.file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })

  const max = await prisma.excelRow.aggregate({ where: { sheetId }, _max: { rowIndex: true } })
  const row = await prisma.excelRow.create({
    data: { sheetId, rowIndex: (max._max.rowIndex ?? 0) + 1, data },
  })
  return Response.json({ row })
}