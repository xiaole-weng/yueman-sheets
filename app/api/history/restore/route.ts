import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const { tableName, recordId, historyId } = await req.json()
  if (!tableName || !recordId) return Response.json({ error: '参数缺失' }, { status: 400 })

  const hist = await prisma.recordHistory.findUnique({ where: { id: Number(historyId) } })
  if (!hist) return Response.json({ error: '历史不存在' }, { status: 404 })

  if (tableName === 'ExcelSheet') {
    const sheet = await prisma.excelSheet.findUnique({ where: { id: Number(recordId) }, include: { file: true } })
    if (sheet && !canEdit(user, sheet.file.ownerId)) return Response.json({ error: '无权修改该用户的数据' }, { status: 403 })
  } else if (tableName === 'ExcelRow') {
    const row = await prisma.excelRow.findUnique({ where: { id: Number(recordId) }, include: { sheet: { include: { file: true } } } })
    if (row && !canEdit(user, row.sheet.file.ownerId)) return Response.json({ error: '无权修改该用户的数据' }, { status: 403 })
  } else if (tableName === 'ExcelFile') {
    const file = await prisma.excelFile.findUnique({ where: { id: Number(recordId) } })
    if (file && !canEdit(user, file.ownerId)) return Response.json({ error: '无权修改该用户的数据' }, { status: 403 })
  }

  const snap: any = hist.snapshot

  if (hist.reason === 'clear-all' && Array.isArray(snap?.clearedRows)) {
    const sheetId = Number(hist.recordId)
    await prisma.excelRow.deleteMany({ where: { sheetId } })
    await prisma.excelRow.createMany({
      data: snap.clearedRows.map((r: any) => ({
        sheetId,
        rowIndex: r.rowIndex ?? 0,
        data: r.data ?? {},
      })),
    })
    const rows = await prisma.excelRow.findMany({ where: { sheetId }, orderBy: { rowIndex: 'asc' } })
    return Response.json({ ok: true, restored: rows.length, rows, replaceAll: true })
  }

  if (tableName === 'ExcelSheet' && Array.isArray(snap?.changes)) {
    let restored = 0
    let skipped = 0
    const ids = snap.changes.map((c: any) => Number(c?.id)).filter((n: number) => Number.isFinite(n))
    const existing = await prisma.excelRow.findMany({ where: { id: { in: ids } }, select: { id: true } })
    const existSet = new Set(existing.map(r => r.id))
    const updates: Array<{ id: number; data: any }> = []
    for (const c of snap.changes) {
      const id = Number(c?.id)
      if (!Number.isFinite(id) || !existSet.has(id)) { skipped++; continue }
      updates.push({ id, data: c.prevData ?? c.nextData ?? {} })
    }
    for (const u of updates) {
      try {
        await prisma.excelRow.update({ where: { id: u.id }, data: { data: u.data, version: { increment: 1 } } })
        restored++
      } catch { skipped++ }
    }
    const rows = updates.length
      ? await prisma.excelRow.findMany({ where: { id: { in: updates.map(update => update.id) } } })
      : []
    return Response.json({ ok: true, restored, skipped, rows })
  }

  const modelMap: Record<string, any> = {
    ExcelRow: prisma.excelRow,
    ExcelSheet: prisma.excelSheet,
    ExcelFile: prisma.excelFile,
  }
  const model = modelMap[tableName]
  if (!model) return Response.json({ error: '非法表' }, { status: 400 })

  const current = await model.findUnique({ where: { id: Number(recordId) } })
  if (!current) return Response.json({ error: '记录不存在' }, { status: 404 })

  const candidate =
    snap?.data ?? snap?.prevData ?? snap?.nextData ?? snap?.currentData ??
    (snap && typeof snap === 'object' && ('col_status' in snap || 'col_0' in snap) ? snap : null)

  if (!candidate || typeof candidate !== 'object') {
    return Response.json({ error: '该历史快照没有可恢复的数据' }, { status: 400 })
  }

  const restoreData: any = { data: candidate }
  if (tableName === 'ExcelRow') restoreData.version = (current.version ?? 1) + 1

  await prisma.recordHistory.create({
    data: {
      tableName,
      recordId: Number(recordId),
      snapshot: { data: (current as any).data } as any,
      changedBy: user.id,
      reason: 'restore',
    },
  })

  const row = await model.update({ where: { id: Number(recordId) }, data: restoreData })
  return Response.json({ row })
}