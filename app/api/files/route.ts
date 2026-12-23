import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET() {
  const user = await requireUser()
  const where: any = { deletedAt: null }
  if (user.role === 'user') where.ownerId = user.id
  const files = await prisma.excelFile.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, fileName: true, fileType: true, size: true,
      parsed: true, parseStatus: true, parseError: true, createdAt: true,
      sheets: { select: { id: true, name: true } },
    },
  })
  return Response.json({ files })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const form = await req.formData()
  const file = form.get('file') as File
  if (!file) return Response.json({ error: '未选择文件' }, { status: 400 })

  const buf = Buffer.from(await file.arrayBuffer())
  const lower = file.name.toLowerCase()
  const isZip = lower.endsWith('.zip')
  const isXlsx = lower.endsWith('.xlsx') || lower.endsWith('.xls')

  const excelFile = await prisma.excelFile.create({
    data: {
      ownerId: user.id,
      fileName: file.name,
      fileType: isXlsx ? 'xlsx' : isZip ? 'zip' : 'archive',
      size: buf.length,
      data: buf,
      parsed: false,
      parseStatus: isXlsx ? 'pending' : 'done',
    },
  })

  return Response.json({ ok: true, fileId: excelFile.id, parseStatus: excelFile.parseStatus })
}