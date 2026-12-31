import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET() {
  const user = await requireUser()
  const isAdmin = user.role === 'admin' || user.role === 'super_admin'
  // 内部的虚拟文件（演示文稿用 __office__、旧版页面用 __pages__）不是用户文件，不能在文件列表里显示
  const where: any = { deletedAt: null, fileName: { notIn: ['__office__', '__pages__'] } }
  if (!isAdmin) where.ownerId = user.id
  const [files, owners] = await Promise.all([
    prisma.excelFile.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, ownerId: true, fileName: true, fileType: true, size: true,
        parsed: true, parseStatus: true, parseError: true, createdAt: true,
        sheets: { select: { id: true, name: true } },
      },
    }),
    isAdmin
      ? prisma.user.findMany({ select: { id: true, username: true }, orderBy: { username: 'asc' } })
      : Promise.resolve([]),
  ])
  const ownerNames = new Map(owners.map(owner => [owner.id, owner.username]))
  return Response.json({
    owners: isAdmin ? owners : [],
    files: files.map(file => ({
      ...file,
      ownerName: isAdmin ? ownerNames.get(file.ownerId) || `用户 ${file.ownerId}` : user.username,
      canDelete: user.role === 'super_admin' || file.ownerId === user.id,
    })),
    canViewAll: isAdmin,
  })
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