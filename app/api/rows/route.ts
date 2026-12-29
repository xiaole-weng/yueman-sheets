import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const body = await req.json().catch(() => ({}))
  const sheetId = Number(body?.sheetId)
  if (!Number.isFinite(sheetId) || sheetId <= 0) {
    return Response.json({ error: '参数错误' }, { status: 400 })
  }

  const sheet = await prisma.excelSheet.findUnique({
    where: { id: sheetId },
    include: { file: true },
  })
  if (!sheet) return Response.json({ error: '工作表不存在' }, { status: 404 })
  if (!canEdit(user, sheet.file?.ownerId)) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }

  const max = await prisma.excelRow.aggregate({
    where: { sheetId },
    _max: { rowIndex: true },
  })
  // 允许前端指定行位置：在空白行里输入时按用户看到的位置建行，内容不会跑到别的行
  const wanted = Number(body?.rowIndex)
  const rowIndex = Number.isInteger(wanted) && wanted > 0 ? wanted : (max._max.rowIndex ?? 0) + 1
  const row = await prisma.excelRow.create({
    data: {
      sheetId,
      data: body?.data && typeof body.data === 'object' ? body.data : {},
      rowIndex,
    },
  })
  return Response.json({ row })
}

export async function GET(req: NextRequest) {
  await requireUser()
  const sheetId = Number(req.nextUrl.searchParams.get('sheetId'))
  const offset = Number(req.nextUrl.searchParams.get('offset') || 0)
  // 单次最多 5 万行：表会一直变大，客户端按 total 分页取完，不在行数上设死上限
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 1000), 50000)
  if (!Number.isFinite(sheetId) || sheetId <= 0) return Response.json({ rows: [], total: 0 })

  const [rows, total] = await Promise.all([
    prisma.excelRow.findMany({
      where: { sheetId },
      select: { id: true, rowIndex: true, data: true, version: true },
      orderBy: { rowIndex: 'asc' },
      skip: offset,
      take: limit,
    }),
    prisma.excelRow.count({ where: { sheetId } }),
  ])

  return Response.json({ rows, total }, {
    headers: {
      'Cache-Control': 'private, max-age=15, stale-while-revalidate=60',
    },
  })
}