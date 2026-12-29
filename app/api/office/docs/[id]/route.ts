import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { canEdit, requireUser } from '@/lib/auth'
import { OFFICE_COLUMNS, createOfficeSheet } from '@/lib/office'

async function loadDoc(id: number) {
  const doc = await prisma.officeDoc.findUnique({ where: { id } })
  if (!doc || doc.deletedAt) return null
  return doc
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const doc = await loadDoc(id)
  if (!doc) return Response.json({ error: '文档不存在' }, { status: 404 })
  if (!canEdit(user, doc.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  let columns: any = null
  if (doc.type === 'sheet') {
    if (!doc.sheetId) {
      const sheetId = await createOfficeSheet(doc.ownerId, doc.title)
      await prisma.officeDoc.update({ where: { id }, data: { sheetId } })
      doc.sheetId = sheetId
      columns = OFFICE_COLUMNS
    } else {
      const sheet = await prisma.excelSheet.findUnique({ where: { id: doc.sheetId } })
      if (sheet) {
        columns = Array.isArray(sheet.columns) ? sheet.columns : []
      } else {
        const sheetId = await createOfficeSheet(doc.ownerId, doc.title)
        await prisma.officeDoc.update({ where: { id }, data: { sheetId } })
        doc.sheetId = sheetId
        columns = OFFICE_COLUMNS
      }
    }
  }

  return Response.json({ doc, columns })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const doc = await loadDoc(id)
  if (!doc) return Response.json({ error: '文档不存在' }, { status: 404 })
  if (!canEdit(user, doc.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const data: any = {}
  if (typeof body?.title === 'string') {
    const title = body.title.trim()
    if (!title) return Response.json({ error: '标题不能为空' }, { status: 400 })
    data.title = title.slice(0, 120)
  }
  if (body?.content != null && doc.type !== 'sheet') {
    data.content = body.content
  }
  if (Object.keys(data).length === 0) {
    return Response.json({ error: '没有要保存的内容' }, { status: 400 })
  }

  const updated = await prisma.officeDoc.update({ where: { id }, data })

  if (data.title && doc.sheetId) {
    await prisma.excelSheet.update({
      where: { id: doc.sheetId },
      data: { name: data.title },
    }).catch(() => {})
  }

  return Response.json({ doc: updated, savedAt: updated.updatedAt })
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const doc = await loadDoc(id)
  if (!doc) return Response.json({ error: '文档不存在' }, { status: 404 })
  if (!canEdit(user, doc.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  await prisma.officeDoc.update({ where: { id }, data: { deletedAt: new Date() } })
  return Response.json({ ok: true })
}
