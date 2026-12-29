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

  // 单元格级保存：在数据库里原子地把这一格并进最新内容（jsonb 合并）。
  // 以前是“先读整行出来，再整体写回”：同一行连续改多个格子时（网络/数据库慢的时候几乎必然并发），
  // 后一次请求拿着自己读到的旧快照覆盖回去，把前一次刚写好的格子抹掉——
  // 表现就是“一个一个慢慢填，过一会儿内容自己没了；手速快就闪一下没了”。
  // 放到 SQL 里做 data || patch，每次更新只动这一格，并发也不会互相覆盖。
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