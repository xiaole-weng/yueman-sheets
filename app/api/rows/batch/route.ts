import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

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
  // 只有文件所有者本人能改数据；管理员/超级管理员只能查看
  if (!canEdit(user, sheet.file?.ownerId)) {
    return Response.json({ error: '无权限修改该用户数据' }, { status: 403 })
  }

  const maxAgg = await prisma.excelRow.aggregate({
    where: { sheetId: sheetId! },
    _max: { rowIndex: true },
  })
  let nextIndex = (maxAgg._max.rowIndex ?? 0) + 1

  const savedRows = new Array(rows.length)
  const queue: Array<() => Promise<void>> = rows.map((r, index) => {
    if (r && Number.isFinite(Number(r.id)) && Number(r.id) > 0) {
      return async () => {
        // 必须递增版本号：其他端靠版本号判断是否需要更新，不递增会导致“填色/批量粘贴不同步”
        await prisma.excelRow.updateMany({
          where: { id: Number(r.id), sheetId: sheetId! },
          data: { data: r.data, version: { increment: 1 }, updatedAt: new Date() },
        })
        savedRows[index] = null
      }
    }
    const wantedIndex = Number(r?.rowIndex)
    // 客户端指定了行号就用客户端的行号（粘贴新建行必须和本机那笔占位行对上，
    // 否则实时同步会把它当成另一条行，界面上会多出重复的一行）
    const rowIndex = Number.isFinite(wantedIndex) && wantedIndex > 0 ? wantedIndex : nextIndex++
    return async () => {
      savedRows[index] = await prisma.excelRow.create({
        data: { sheetId: sheetId!, data: r.data, rowIndex },
      })
    }
  })

  async function run() {
    while (queue.length) {
      const job = queue.shift()
      if (job) await job()
    }
  }
  await Promise.all(Array.from({ length: 5 }).map(() => run()))

  return Response.json({
    ok: true,
    count: rows.length,
    ...(reason === 'paste' || reason === 'merge-cells' ? { rows: savedRows } : {}),
  })
}