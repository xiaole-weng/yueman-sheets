import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const body = await req.json().catch(() => ({}))

  const sheetId = body?.sheetId != null ? Number(body.sheetId) : null
  const rowIds: number[] = Array.isArray(body?.rowIds)
    ? body.rowIds.map(Number).filter((n: number) => Number.isFinite(n))
    : []

  if (sheetId == null && rowIds.length === 0) {
    return Response.json({ error: '缺少 sheetId 或 rowIds' }, { status: 400 })
  }

  if (sheetId != null) {
    const sheet = await prisma.excelSheet.findUnique({
      where: { id: sheetId },
      include: { file: true }, // 通过 file 拿 ownerId
    })
    if (!sheet) return Response.json({ error: '工作表不存在' }, { status: 404 })

    const ownerId = sheet.file?.ownerId
    if (user.role !== 'super_admin' && ownerId !== user.id) {
      return Response.json({ error: '无权限' }, { status: 403 })
    }

    // 清空前把现有行写入历史，便于误清后查回/恢复
    const before = await prisma.excelRow.findMany({
      where: { sheetId },
      select: { id: true, rowIndex: true, data: true },
      orderBy: { rowIndex: 'asc' },
    })
    if (before.length > 0) {
      await prisma.recordHistory.create({
        data: {
          tableName: 'ExcelSheet',
          recordId: sheetId,
          snapshot: { clearedRows: before } as any,
          changedBy: user.id,
          reason: 'clear-all',
        },
      })
    }

    const result = await prisma.excelRow.deleteMany({ where: { sheetId } })
    return Response.json({ ok: true, deleted: result.count })
  }

  // 按 rowIds 批量删除：先查出所属 sheet，再校验权限
  const rows = await prisma.excelRow.findMany({
    where: { id: { in: rowIds } },
    select: { id: true, sheetId: true },
  })
  const sheetIds = Array.from(new Set(rows.map(r => r.sheetId)))
  if (sheetIds.length > 0) {
    const sheets = await prisma.excelSheet.findMany({
      where: { id: { in: sheetIds } },
      include: { file: true },
    })
    for (const s of sheets) {
      if (user.role !== 'super_admin' && s.file?.ownerId !== user.id) {
        return Response.json({ error: '无权限' }, { status: 403 })
      }
    }
  }

    // 清空前把现有行写入历史，便于误清后查回/恢复
    const before = await prisma.excelRow.findMany({
      where: { sheetId },
      select: { id: true, rowIndex: true, data: true },
      orderBy: { rowIndex: 'asc' },
    })
    if (before.length > 0) {
      await prisma.recordHistory.create({
        data: {
          tableName: 'ExcelSheet',
          recordId: sheetId,
          snapshot: { clearedRows: before } as any,
          changedBy: user.id,
          reason: 'clear-all',
        },
      })
    }

    const result = await prisma.excelRow.deleteMany({ where: { sheetId } })
    return Response.json({ ok: true, deleted: result.count })
}