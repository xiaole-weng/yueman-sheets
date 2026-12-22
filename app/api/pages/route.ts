import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

const DEFAULT_COLUMNS = [
  { key: 'col0', label: 'A', width: 140 },
  { key: 'col1', label: 'B', width: 140 },
  { key: 'col2', label: 'C', width: 140 },
]

async function ensurePageSheet(page: any, ownerId: number | null) {
  if (page.sheetId) return page
  const virtualOwnerId = ownerId ?? page.ownerId ?? 1
  let file = await prisma.excelFile.findFirst({
    where: { ownerId: virtualOwnerId, fileName: '__pages__' },
  })
  if (!file) {
    file = await prisma.excelFile.create({
      data: {
        ownerId: virtualOwnerId,
        fileName: '__pages__',
        fileType: 'virtual',
        parseStatus: 'done',
        parsed: true,
      },
    })
  }
  const sheet = await prisma.excelSheet.create({
    data: {
      fileId: file.id,
      name: page.name,
      columns: (page.columns as any) || DEFAULT_COLUMNS,
      sortOrder: page.sortOrder,
    },
  })
  const updated = await prisma.sheetPage.update({
    where: { id: page.id },
    data: { sheetId: sheet.id },
  })
  return updated
}

export async function GET() {
  const user = await requireUser()
  const where: any = {}
  if (user.role === 'user') where.ownerId = user.id
  let pages = await prisma.sheetPage.findMany({
    where,
    orderBy: { sortOrder: 'asc' },
  })
  for (const p of pages) {
    if (!p.sheetId) {
      await ensurePageSheet(p, p.ownerId ?? null)
    }
  }
  pages = await prisma.sheetPage.findMany({
    where,
    orderBy: { sortOrder: 'asc' },
  })
  return Response.json({ pages })
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser()
    const { name } = await req.json()
    if (!name) return Response.json({ error: '页面名不能为空' }, { status: 400 })
    const max = await prisma.sheetPage.aggregate({ _max: { sortOrder: true } })
    const ownerId = user.role === 'user' ? user.id : null
    const page = await prisma.sheetPage.create({
      data: {
        ownerId,
        name,
        sortOrder: (max._max.sortOrder ?? 0) + 1,
        columns: DEFAULT_COLUMNS as any,
      },
    })
    await ensurePageSheet(page, ownerId)
    const fresh = await prisma.sheetPage.findUnique({ where: { id: page.id } })
    return Response.json({ page: fresh })
  } catch (e: any) {
    return Response.json({ error: e?.message || '新增页面失败' }, { status: 500 })
  }
}