import { NextRequest, NextResponse } from 'next/server'
import { jwtVerify } from 'jose'

const secret = new TextEncoder().encode(process.env.JWT_SECRET || 'yueman-sso-2026-secret')
const COOKIE = 'wb_session'
const PUBLIC_PATHS = ['/login', '/register']
// 不需要登录就能访问的接口（健康检查、登录注册、SSO 回调）
const API_PUBLIC = ['/api/health', '/api/auth/login', '/api/auth/register', '/api/sso/redirect']

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  // 静态资源（含扩展名的文件）直接放行
  if (/\.[a-zA-Z0-9]+$/.test(pathname)) return NextResponse.next()
  if (PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next()
  }
  if (API_PUBLIC.some(p => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next()
  }

  const token = req.cookies.get(COOKIE)?.value
  if (token) {
    try {
      await jwtVerify(token, secret)
      return NextResponse.next()
    } catch {
      // token 无效，按未登录处理
    }
  }

  // 接口请求：直接返回 401。以前这里被放行到路由里，由 requireUser 抛响应，
  // Next 会把每次 401 当错误打印（日志里成片的 “⨯ 响应 { 状态：401 }”）。
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: '未登录' }, { status: 401 })
  }

  const url = req.nextUrl.clone()
  url.pathname = '/login'
  url.search = ''
  return NextResponse.redirect(url)
}

export const config = {
  // API 也要经过中间件：未登录时在网关层就返回 401，不进入路由、不打错误日志
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
