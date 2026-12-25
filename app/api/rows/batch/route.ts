import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const body = await req.json().catch(() => ({}))
  const sheetId = body?.sheetId != null ? Number(body.sheetId) : null
  const rows: any[] = Array.isArray(body?.rows) ? body.rows : []
  const reason: string = body?.reason || 'batch'

  if (!Number.isFinite(sheetId) || rows.length === 0) {
    return Response.json({ error: '参数错误' }, { status: 400 })
  }

  const sheet = await prisma.excelSheet.findUnique({
    where: { id: sheetId! },
    include: { file: true },
  })
  if (!sheet) return Response.json({ error: '工作表不存在' }, { status: 404 })
  if (user.role === 'user' && sheet.file?.ownerId !== user.id) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }
  if (user.role === 'admin' && sheet.file?.ownerId !== user.id) {
    return Response.json({ error: '管理员无权修改用户文件' }, { status: 403 })
  }

  const maxAgg = await prisma.excelRow.aggregate({
    where: { sheetId: sheetId! },
    _max: { rowIndex: true },
  })
  let nextIndex = (maxAgg._max.rowIndex ?? 0) + 1

  const toUpdate = rows.filter(r => r && Number.isFinite(Number(r.id)) && Number(r.id) > 0)
  const toCreate = rows.filter(r => !r || !Number.isFinite(Number(r.id)) || Number(r.id) <= 0)

  // 写历史快照（批量 changes）
  if (toUpdate.length) {
    const prevRows = await prisma.excelRow.findMany({
      where: { id: { in: toUpdate.map(r => Number(r.id)) } },
      select: { id: true, data: true },
    })
    const prevMap = new Map(prevRows.map(r => [r.id, r.data]))
    await prisma.recordHistory.create({
      data: {
        tableName: 'ExcelSheet',
        recordId: sheetId!,
        snapshot: {
          changes: toUpdate.map(r => ({
            id: Number(r.id),
            prevData: prevMap.get(Number(r.id)) ?? null,
            nextData: r.data,
          })),
        } as any,
        changedBy: user.id,
        reason,
      },
    })
  }

  // 串行事务，避免并发打满连接池
  await prisma.$transaction(async tx => {
    for (const r of toUpdate) {
      await tx.excelRow.update({ where: { id: Number(r.id) }, data: { data: r.data } })
    }
    for (const r of toCreate) {
      await tx.excelRow.create({ data: { sheetId: sheetId!, data: r.data, rowIndex: nextIndex++ } })
    }
  }, { timeout: 30000 })

  return Response.json({ ok: true, count: rows.length })
}