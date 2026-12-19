import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET() {
  const user = await requireUser()
  const items = await prisma.shareItem.findMany({
    where: user.role === 'user' ? { visible: true } : {},
    orderBy: { createdAt: 'desc' },
  })
  return Response.json({ items })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  if (user.role !== 'admin' && user.role !== 'super_admin') {
    return Response.json({ error: '无权限' }, { status: 403 })
  }
  const { title, type, url, fileId, note } = await req.json()
  if (!title || !type) return Response.json({ error: '参数缺失' }, { status: 400 })
  const item = await prisma.shareItem.create({
    data: { title, type, url, fileId, note, createdBy: user.id },
  })
  return Response.json({ item })
}