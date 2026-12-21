import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const sheet = await prisma.excelSheet.findUnique({ where: { id }, include: { file: true } })
  if (!sheet) return Response.json({ error: '不存在' }, { status: 404 })
  if (!canEdit(user, sheet.file.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  const { label, index } = await req.json()
  if (!label) return Response.json({ error: '列名不能为空' }, { status: 400 })

  const columns = (sheet.columns as any[]) || []
  const key = `col_custom_${Date.now()}`
  const insertAt = typeof index === 'number' ? Math.max(0, Math.min(index, columns.length)) : columns.length
  const next = [...columns]
  next.splice(insertAt, 0, { key, label })

  await prisma.excelSheet.update({ where: { id }, data: { columns: next } })
  return Response.json({ columns: next, key })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const sheet = await prisma.excelSheet.findUnique({ where: { id }, include: { file: true } })
  if (!sheet) return Response.json({ error: '不存在' }, { status: 404 })
  if (!canEdit(user, sheet.file.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  const key = req.nextUrl.searchParams.get('key')
  if (!key) return Response.json({ error: '缺少列 key' }, { status: 400 })

  const columns = ((sheet.columns as any[]) || []).filter(c => c.key !== key)
  await prisma.excelSheet.update({ where: { id }, data: { columns } })
  return Response.json({ columns })
}