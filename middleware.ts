import { NextRequest, NextResponse } from 'next/server'
import { jwtVerify } from 'jose'

const secret = new TextEncoder().encode(process.env.JWT_SECRET || 'yueman-sso-2026-secret')
const COOKIE = 'wb_session'
const PUBLIC_PATHS = ['/login', '/register']

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  // 静态资源（含扩展名的文件）直接放行
  if (/\.[a-zA-Z0-9]+$/.test(pathname)) return NextResponse.next()
  if (PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`))) {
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

  const url = req.nextUrl.clone()
  url.pathname = '/login'
  url.search = ''
  return NextResponse.redirect(url)
}

export const config = {
  // API 与 Next 内部资源不经过中间件
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
}
