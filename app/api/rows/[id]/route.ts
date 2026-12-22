import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const old = await prisma.excelRow.findUnique({
    where: { id },
    include: { sheet: { include: { file: true } } },
  })
  if (!old) return Response.json({ error: '不存在' }, { status: 404 })
  if (!canEdit(user, old.sheet.file.ownerId)) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }

  const { data, version } = await req.json()
  if (version !== old.version) {
    return Response.json({ error: '冲突' }, { status: 409 })
  }

  await prisma.recordHistory.create({
    data: {
      tableName: 'ExcelRow',
      recordId: id,
      snapshot: { data: (old as any).data } as any,
      changedBy: user.id,
      reason: 'edit',
    },
  })

  const row = await prisma.excelRow.update({
    where: { id },
    data: { data, version: old.version + 1 },
  })
  return Response.json({ row })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const old = await prisma.excelRow.findUnique({
    where: { id },
    include: { sheet: { include: { file: true } } },
  })
  if (!old) return Response.json({ error: '不存在' }, { status: 404 })
  if (!canEdit(user, old.sheet.file.ownerId)) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }

  await prisma.recordHistory.create({
    data: {
      tableName: 'ExcelRow',
      recordId: id,
      snapshot: { data: (old as any).data } as any,
      changedBy: user.id,
      reason: 'delete',
    },
  })

  await prisma.excelRow.delete({ where: { id } })
  return Response.json({ ok: true })
}