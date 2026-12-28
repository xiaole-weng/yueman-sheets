import { prisma } from '@/lib/db'

export const dynamic = 'force-dynamic'

// 供 Fly 健康检查使用：能连上数据库才返回 ok
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e: any) {
    return Response.json({ ok: false, error: e?.message || 'db error' }, { status: 503 })
  }
}
