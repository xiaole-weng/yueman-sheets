import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET() {
  await requireUser()
  const items = await prisma.shareItem.findMany({
    where: { visible: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, title: true, type: true, url: true, fileId: true, note: true, createdAt: true },
  })
  return Response.json({ items })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  if (user.role !== 'admin' && user.role !== 'super_admin') {
    return Response.json({ error: '无权限' }, { status: 403 })
  }
  const body = await req.json().catch(() => ({}))
  const title = String(body?.title || '').trim()
  const type = String(body?.type || 'link')
  if (!title) return Response.json({ error: '标题不能为空' }, { status: 400 })
  const item = await prisma.shareItem.create({
    data: {
      title,
      type,
      url: body?.url ? String(body.url) : null,
      fileId: body?.fileId ? Number(body.fileId) : null,
      note: body?.note ? String(body.note) : null,
      visible: true,
      createdBy: user.id,
    },
    select: { id: true, title: true, type: true, url: true, fileId: true, note: true, createdAt: true },
  })
  return Response.json({ item })
}