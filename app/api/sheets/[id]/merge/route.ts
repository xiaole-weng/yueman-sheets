import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const sheet = await prisma.excelSheet.findUnique({ where: { id }, include: { file: true } })
  if (!sheet) return Response.json({ error: '不存在' }, { status: 404 })
  if (!canEdit(user, sheet.file.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  const { ref } = await req.json()
  if (!ref) return Response.json({ error: '缺少合并范围' }, { status: 400 })

  const merges = new Set<string>(((sheet.merges as string[]) || []))
  merges.add(ref)
  const next = Array.from(merges)

  await prisma.excelSheet.update({ where: { id }, data: { merges: next } })
  return Response.json({ merges: next })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const sheet = await prisma.excelSheet.findUnique({ where: { id }, include: { file: true } })
  if (!sheet) return Response.json({ error: '不存在' }, { status: 404 })
  if (!canEdit(user, sheet.file.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  const ref = req.nextUrl.searchParams.get('ref')
  if (!ref) return Response.json({ error: '缺少范围' }, { status: 400 })

  const next = ((sheet.merges as string[]) || []).filter(m => m !== ref)
  await prisma.excelSheet.update({ where: { id }, data: { merges: next } })
  return Response.json({ merges: next })
}