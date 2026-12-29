import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const { tableName, recordId, historyId, direction: requestedDirection } = await req.json()
  if (!tableName || !recordId) return Response.json({ error: '参数缺失' }, { status: 400 })
  const direction: 'prev' | 'next' = requestedDirection === 'next' ? 'next' : 'prev'

  const hist = await prisma.recordHistory.findUnique({ where: { id: Number(historyId) } })
  if (!hist) return Response.json({ error: '历史不存在' }, { status: 404 })
  if (hist.tableName !== tableName || hist.recordId !== Number(recordId)) {
    return Response.json({ error: '历史记录与目标不匹配' }, { status: 400 })
  }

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
    if (direction === 'prev' && snap.clearedRows.length) {
      await prisma.excelRow.createMany({
        data: snap.clearedRows.map((r: any) => ({
          ...(Number.isFinite(Number(r.id)) ? { id: Number(r.id) } : {}),
          sheetId,
          rowIndex: r.rowIndex ?? 0,
          data: r.data ?? {},
        })),
      })
    }
    const rows = await prisma.excelRow.findMany({ where: { sheetId }, orderBy: { rowIndex: 'asc' } })
    return Response.json({ ok: true, restored: rows.length, rows, replaceAll: true })
  }

  if (tableName === 'ExcelSheet' && Array.isArray(snap?.changes)) {
    let restored = 0
    let skipped = 0
    const sheetId = Number(hist.recordId)
    const ids = snap.changes.map((c: any) => Number(c?.id)).filter((n: number) => Number.isInteger(n) && n > 0)
    const existing = await prisma.excelRow.findMany({ where: { id: { in: ids }, sheetId } })
    const existMap = new Map(existing.map(row => [row.id, row]))
    const deletedIds: number[] = []
    const eventChanges: any[] = []

    // 一次撤销可能涉及很多行：改成每 8 行并发写，多次连续撤销时不会一行一行排队等
    const restoreOne = async (c: any) => {
      const id = Number(c?.id)
      if (!Number.isInteger(id) || id <= 0) { skipped++; return }
      const current = existMap.get(id)
      const targetData = direction === 'next'
        ? (c.nextData === undefined ? {} : c.nextData)
        : (c.prevData === undefined ? (c.nextData ?? {}) : c.prevData)
      try {
        if (current && targetData === null) {
          await prisma.excelRow.delete({ where: { id } })
          deletedIds.push(id)
        } else if (current) {
          await prisma.excelRow.update({ where: { id }, data: { data: targetData ?? {}, version: { increment: 1 } } })
        } else if (targetData !== null) {
          await prisma.excelRow.create({
            data: { id, sheetId, rowIndex: Number(c.rowIndex) || 0, data: targetData ?? {} },
          })
        } else {
          skipped++
          return
        }
        eventChanges.push({
          id,
          rowIndex: current?.rowIndex ?? c.rowIndex ?? 0,
          prevData: current?.data ?? null,
          nextData: targetData,
        })
        restored++
      } catch { skipped++ }
    }

    const changeList: any[] = snap.changes
    for (let i = 0; i < changeList.length; i += 8) {
      await Promise.all(changeList.slice(i, i + 8).map(c => restoreOne(c)))
    }

    let newHistoryId: number | null = null
    if (eventChanges.length) {
      const created = await prisma.recordHistory.create({
        data: {
          tableName: 'ExcelSheet',
          recordId: sheetId,
          snapshot: { changes: eventChanges },
          changedBy: user.id,
          reason: direction === 'next' ? 'redo' : requestedDirection === 'prev' ? 'undo' : 'restore',
        },
      })
      newHistoryId = created.id
    }
    const deleted = new Set(deletedIds)
    const resultIds = ids.filter(id => !deleted.has(id))
    const rows = resultIds.length
      ? await prisma.excelRow.findMany({ where: { id: { in: resultIds }, sheetId } })
      : []
    return Response.json({ ok: true, restored, skipped, rows, deletedIds, historyId: newHistoryId })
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
