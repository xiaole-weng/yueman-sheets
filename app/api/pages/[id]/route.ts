import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  if (!Number.isFinite(id)) {
    return Response.json({ error: '无效的页面 ID' }, { status: 400 })
  }

  const page = await prisma.sheetPage.findUnique({ where: { id } })
  if (!page) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role !== 'super_admin' && page.ownerId !== user.id) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const data: any = {}

  if (typeof body?.name === 'string') {
    const name = body.name.trim()
    if (!name) return Response.json({ error: '页面名称不能为空' }, { status: 400 })
    data.name = name
  }

  if (body?.columns != null) {
    data.columns = body.columns
  }

  if (Object.keys(data).length === 0) {
    return Response.json({ error: '没有要更新的字段' }, { status: 400 })
  }

  const updated = await prisma.sheetPage.update({ where: { id }, data })

  // 同步到对应 ExcelSheet
  if (page.sheetId) {
    const sheetData: any = {}
    if (data.name) sheetData.name = data.name
    if (data.columns) sheetData.columns = data.columns
    if (Object.keys(sheetData).length > 0) {
      await prisma.excelSheet.update({
        where: { id: page.sheetId },
        data: sheetData,
      })
    }
  }

  return Response.json({ page: updated })
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  if (!Number.isFinite(id)) {
    return Response.json({ error: '无效的页面 ID' }, { status: 400 })
  }

  const page = await prisma.sheetPage.findUnique({ where: { id } })
  if (!page) return Response.json({ error: '不存在' }, { status: 404 })
  if (user.role !== 'super_admin' && page.ownerId !== user.id) {
    return Response.json({ error: '无权限' }, { status: 403 })
  }

  // 删页面前删对应 sheet（级联删行）
  if (page.sheetId) {
    await prisma.excelSheet.delete({ where: { id: page.sheetId } }).catch(() => {})
  }
  await prisma.sheetPage.delete({ where: { id } })
  return Response.json({ ok: true })
}