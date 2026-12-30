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
  const { data, colKey, value } = body || {}

  // 单元格级保存不再每次写一条“整行快照”历史：那是一次额外的插入 + 大 JSON 写入，
  // 是每次敲格子都变慢的主要原因。整行更新/删除仍照常记录历史。
  if (typeof colKey === 'string' && colKey) {
    const patch = JSON.stringify({ [colKey]: value })
    await prisma.$executeRaw`
      UPDATE "ExcelRow"
      SET data = (COALESCE(data::jsonb, '{}'::jsonb) || ${patch}::jsonb)::json,
          version = version + 1,
          "updatedAt" = NOW()
      WHERE id = ${id}
    `
    const row = await prisma.excelRow.findUnique({
      where: { id },
      select: { id: true, rowIndex: true, data: true, version: true },
    })
    return Response.json({ row })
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

  // 整行写入不再因“版本号不一致”直接拒绝：这个表只有所有者本人能编辑，
  // 之前的“冲突 409”全部来自本机乐观版本号与服务端短暂不同步，
  // 拒绝后客户端又没有兜底，结果就是“用户已清除/已改，服务端还是旧内容，管理员一直看到老数据”。
  // 这里以最后一次写入为准，版本号只做自增。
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