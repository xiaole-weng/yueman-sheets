import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const MAX_SIZE = 2 * 1024 * 1024

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const form = await req.formData()
  const file = form.get('file') as File | null
  if (!file || typeof file === 'string') return Response.json({ error: '请选择头像图片' }, { status: 400 })
  if (!ALLOWED_TYPES.has(file.type)) return Response.json({ error: '仅支持 JPG、PNG、WebP 或 GIF 图片' }, { status: 400 })
  if (file.size > MAX_SIZE) return Response.json({ error: '头像图片不能超过 2MB' }, { status: 400 })

  const avatarData = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`
  await prisma.user.update({ where: { id: user.id }, data: { avatarData } })
  return Response.json({ ok: true, avatarData })
}
