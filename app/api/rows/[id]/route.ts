import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  await requireUser()
  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: '参数错误' }, { status: 400 })
  const row = await prisma.excelRow.findUnique({
    where: { id },
    select: { id: true, rowIndex: true, data: true, version: true },
  })
  if (!row) return Response.json({ error: '不存在' }, { status: 404 })
  return Response.json({ row }, { headers: { 'Cache-Control': 'no-store' } })
}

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

  const body: any = await req.json().catch(() => ({}))
  const { data, version, colKey, value } = body || {}

  await prisma.recordHistory.create({
    data: {
      tableName: 'ExcelRow',
      recordId: id,
      snapshot: { data: (old as any).data } as any,
      changedBy: user.id,
      reason: 'edit',
    },
  })

  // 单元格级保存：只把这一格合并进数据库里的最新内容。
  // 同一行快速连续编辑多个格子时，如果各自提交整行快照，先到的请求会把后改的格子覆盖掉，
  // 表现为“有的单元格有内容、有的没保存”，所以这里按格子合并、不做整行覆盖。
  if (typeof colKey === 'string' && colKey) {
    const merged = { ...((old.data as any) || {}), [colKey]: value }
    const row = await prisma.excelRow.update({
      where: { id },
      data: { data: merged, version: old.version + 1 },
    })
    return Response.json({ row })
  }

  if (version !== old.version) {
    return Response.json({ error: '冲突' }, { status: 409 })
  }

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