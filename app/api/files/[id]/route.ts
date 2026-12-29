import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser, canEdit } from '@/lib/auth'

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
    // 只要登录成功就能下载原文件（共享里的下载不再提示无权限）
    const bytes = file.data ? new Uint8Array(file.data) : new Uint8Array(0)
    const isZip = file.fileType === 'zip' || file.fileName.toLowerCase().endsWith('.zip')
    return new Response(bytes, {
      headers: {
        'Content-Type': isZip ? 'application/zip' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        // 明确长度并允许浏览器缓存，重复下载不再每次回源，速度最快
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'private, max-age=300',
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
  if (!canEdit(user, file.ownerId)) return Response.json({ error: '无权删除该用户的文件' }, { status: 403 })
  await prisma.excelFile.update({ where: { id }, data: { deletedAt: new Date() } })
  return Response.json({ ok: true })
}