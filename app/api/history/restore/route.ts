import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const { tableName, recordId, historyId } = await req.json()
  if (!tableName || !recordId) return Response.json({ error: '参数缺失' }, { status: 400 })

  const hist = await prisma.recordHistory.findUnique({ where: { id: Number(historyId) } })
  if (!hist) return Response.json({ error: '历史不存在' }, { status: 404 })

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
    await prisma.recordHistory.create({
      data: {
        tableName: 'ExcelSheet',
        recordId: sheetId,
        snapshot: { restoredFrom: hist.id } as any,
        changedBy: user.id,
        reason: 'restore-clear-all',
      },
    })
    return Response.json({ ok: true, restored: snap.clearedRows.length })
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

  const restoreData: any = snap?.data != null ? { data: snap.data } : {}
  if (Object.keys(restoreData).length === 0) {
    return Response.json({ error: '该历史快照没有可恢复的数据' }, { status: 400 })
  }
  if (tableName === 'ExcelRow') {
    restoreData.version = (current.version ?? 1) + 1
  }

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