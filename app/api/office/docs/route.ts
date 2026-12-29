import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'
import {
  defaultContent, defaultTitle, isOfficeType, createOfficeSheet,
} from '@/lib/office'

export async function GET(req: NextRequest) {
  const user = await requireUser()
  const type = req.nextUrl.searchParams.get('type')
  const where: any = { deletedAt: null }
  if (user.role !== 'super_admin') where.ownerId = user.id
  if (type && isOfficeType(type)) where.type = type

  const docs = await prisma.officeDoc.findMany({
    where,
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true, type: true, title: true, sheetId: true,
      createdAt: true, updatedAt: true,
    },
  })
  return Response.json({ docs })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const body = await req.json().catch(() => ({}))
  if (!isOfficeType(body?.type)) {
    return Response.json({ error: '不支持的文件类型' }, { status: 400 })
  }
  const type = body.type
  const title = String(body?.title || '').trim().slice(0, 120) || defaultTitle(type)
  const sheetId = type === 'sheet' ? await createOfficeSheet(user.id, title) : null

  const doc = await prisma.officeDoc.create({
    data: {
      ownerId: user.id,
      type,
      title,
      content: defaultContent(type),
      sheetId,
    },
  })
  return Response.json({ doc })
}
