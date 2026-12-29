export const dynamic = 'force-dynamic'

// 供 Fly 健康检查使用：只判断进程是否还能响应（存活检查）。
// 不查数据库：数据库偶发慢/连接池排队时，如果这里也失败，Fly 会直接把实例摘掉，
// 变成整站 503，反而放大故障。
export async function GET() {
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
}
