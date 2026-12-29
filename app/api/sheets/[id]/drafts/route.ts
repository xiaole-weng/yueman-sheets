import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// 编辑中的临时内容：别人（含管理员）通过 SSE 实时看到“正在输入”的文字，提交后立即清掉。
// 这只是界面上的临时提示、不写业务数据，任何登录用户都可以上报，避免权限判断失败导致同步不生效。
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const sheetId = Number(params.id)
  if (!Number.isInteger(sheetId) || sheetId <= 0) return Response.json({ error: '参数错误' }, { status: 400 })

  const body = await req.json().catch(() => ({}))
  const rowId = Number(body?.rowId)
  const colKey = String(body?.colKey || '')
  const value = String(body?.value ?? '')
  // rowId 允许负数：还没建行的空白行用 -(1000+行号) 表示，别人按行号对上就能实时看到输入内容
  if (!Number.isInteger(rowId) || rowId === 0 || !colKey) return Response.json({ error: '参数错误' }, { status: 400 })

  if (!value) {
    await prisma.sheetDraft.deleteMany({ where: { sheetId, rowId, colKey } })
    return Response.json({ ok: true })
  }

  await prisma.sheetDraft.upsert({
    where: { sheetId_rowId_colKey: { sheetId, rowId, colKey } },
    update: { value: value.slice(0, 4000), updatedBy: user.id },
    create: { sheetId, rowId, colKey, value: value.slice(0, 4000), updatedBy: user.id },
  })
  return Response.json({ ok: true })
}
