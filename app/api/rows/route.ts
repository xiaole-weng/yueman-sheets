import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const user = await requireUser()
  const sheetId = Number(req.nextUrl.searchParams.get('sheetId'))
  if (!sheetId) return Response.json({ rows: [] })
  const sheet = await prisma.excelSheet.findUnique({ where: { id: sheetId }, include: { file: true } })
  if (!sheet) return Response.json({ rows: [] })
  if (user.role === 'user' && sheet.file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
  const rows = await prisma.excelRow.findMany({ where: { sheetId }, orderBy: { id: 'asc' } })
  return Response.json({ rows })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const { sheetId, data } = await req.json()
  const sheet = await prisma.excelSheet.findUnique({ where: { id: sheetId }, include: { file: true } })
  if (!sheet) return Response.json({ error: 'sheet 不存在' }, { status: 404 })
  if (user.role === 'user' && sheet.file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
  const row = await prisma.excelRow.create({ data: { sheetId, data } })
  return Response.json({ row })
}