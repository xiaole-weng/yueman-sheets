import { PrismaClient } from '@prisma/client'

// 连接池大小：SSE 实时同步、保存、轮询都会占用连接，连接太少会频繁超时
// （线上出现过 connection pool 超时导致整站 500、实例被判不健康）
function databaseUrl() {
  const raw = process.env.DATABASE_URL
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    url.searchParams.set('connection_limit', '15')
    url.searchParams.set('pool_timeout', '30')
    return url.toString()
  } catch {
    return raw
  }
}

const g = global as unknown as { prisma?: PrismaClient }
const url = databaseUrl()
export const prisma = g.prisma ?? new PrismaClient(url ? { datasources: { db: { url } } } : undefined)
if (process.env.NODE_ENV !== 'production') g.prisma = prisma
