import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const body = await req.json().catch(() => ({}))

  // 支持按 sheetId 或 rowIds 批量清除
  const sheetId = body?.sheetId != null ? Number(body.sheetId) : null
  const rowIds: number[] = Array.isArray(body?.rowIds)
    ? body.rowIds.map(Number).filter((n: number) => Number.isFinite(n))
    : []

  if (sheetId == null && rowIds.length === 0) {
    return Response.json({ error: '缺少 sheetId 或 rowIds' }, { status: 400 })
  }

  // 权限校验：确认 sheet 归属
  if (sheetId != null) {
    const sheet = await prisma.sheet.findUnique({ where: { id: sheetId } })
    if (!sheet) return Response.json({ error: '工作表不存在' }, { status: 404 })
    if (user.role !== 'super_admin' && sheet.ownerId !== user.id) {
      return Response.json({ error: '无权限' }, { status: 403 })
    }

    // 一条 SQL 批量删除，避免逐行删除造成连接池超时
    const result = await prisma.sheetRow.deleteMany({ where: { sheetId } })
    return Response.json({ ok: true, deleted: result.count })
  }

  // 按 rowIds 批量删除
  const result = await prisma.sheetRow.deleteMany({ where: { id: { in: rowIds } } })
  return Response.json({ ok: true, deleted: result.count })
}