import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const isDownload = req.nextUrl.searchParams.get('download') === '1'

  if (isDownload) {
    const file = await prisma.excelFile.findUnique({
      where: { id },
      select: { ownerId: true, deletedAt: true, fileName: true, fileType: true, data: true },
    })
    if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
    if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })

    const raw = file.data ? Buffer.from(new Uint8Array(file.data)) : Buffer.alloc(0)
    const isZip = file.fileType === 'zip' || file.fileName.toLowerCase().endsWith('.zip')
    return new Response(raw, {
      headers: {
        'Content-Type': isZip ? 'application/zip' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      },
    })
  }

  const file = await prisma.excelFile.findUnique({
    where: { id },
    select: {
      id: true,
      ownerId: true,
      fileName: true,
      fileType: true,
      size: true,
      parsed: true,
      parseStatus: true,
      parseError: true,
      createdAt: true,
      updatedAt: true,
      deletedAt: true,
      sheets: {
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          fileId: true,
          name: true,
          columns: true,
          merges: true,
          colWidths: true,
          conditions: true,
          autoFilter: true,
          sortOrder: true,
        },
      },
    },
  })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
  return Response.json({ file })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const file = await prisma.excelFile.findUnique({ where: { id } })
  if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
  await prisma.excelFile.update({ where: { id }, data: { deletedAt: new Date() } })
  return Response.json({ ok: true })
}