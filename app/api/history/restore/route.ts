import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const { tableName, recordId, historyId } = await req.json()
  if (!tableName || !recordId) return Response.json({ error: '参数缺失' }, { status: 400 })

  const hist = await prisma.recordHistory.findUnique({ where: { id: Number(historyId) } })
  if (!hist) return Response.json({ error: '历史不存在' }, { status: 404 })

  const modelMap: Record<string, any> = {
    ExcelRow: prisma.excelRow,
    ExcelSheet: prisma.excelSheet,
    ExcelFile: prisma.excelFile,
  }
  const model = modelMap[tableName]
  if (!model) return Response.json({ error: '非法表' }, { status: 400 })

  const current = await model.findUnique({ where: { id: Number(recordId) } })
  if (!current) return Response.json({ error: '记录不存在' }, { status: 404 })

  await prisma.recordHistory.create({
    data: {
      tableName,
      recordId: Number(recordId),
      snapshot: current as any,
      changedBy: user.id,
      reason: 'restore',
    },
  })

  const snap: any = hist.snapshot
  delete snap.id
  const row = await model.update({ where: { id: Number(recordId) }, data: snap })
  return Response.json({ row })
}