import './globals.css'
import Link from 'next/link'
import { getSession } from '@/lib/auth'

export const metadata = {
  title: '云端表格',
  icons: { icon: '/icon.ico' },
}
export const dynamic = 'force-dynamic'

const EXTERNAL_TABS = [
  { label: '个人日志+黑名单', href: 'https://yueman-2026.fly.dev' },
  { label: '费用明细+月满', href: 'https://yueman2026.fly.dev' },
]

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession()

  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <header className="sticky top-0 z-50 bg-gradient-to-r from-blue-900 to-blue-700 text-white shadow-md">
          <div className="max-w-7xl mx-auto px-4 h-16 flex items-center gap-2">
            {user && (
              <nav className="flex items-center gap-1">
                <NavLink href="/share">共享</NavLink>
                <NavLink href="/files">文件</NavLink>
                {EXTERNAL_TABS.map(t => (
                  <a key={t.href} href={t.href} target="_blank" rel="noopener noreferrer"
                     className="px-3 py-2 rounded-lg hover:bg-white/10 text-sm md:text-base font-medium whitespace-nowrap transition">
                    {t.label}
                  </a>
                ))}
                {user.role === 'super_admin' && <NavLink href="/admin">管理</NavLink>}
              </nav>
            )}
            <div className="ml-auto flex items-center gap-3">
              {user ? (
                <>
                  <span className="text-sm opacity-90 hidden sm:inline">{user.username}</span>
                  <form action="/api/auth/logout" method="post">
                    <button className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-medium transition">退出</button>
                  </form>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <NavLink href="/register">注册</NavLink>
                  <Link href="/login" className="px-4 py-1.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-sm font-semibold transition">登录</Link>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="max-w-7xl mx-auto p-4 md:p-6">{children}</main>
      </body>
    </html>
  )
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="px-3 py-2 rounded-lg hover:bg-white/10 text-sm md:text-base font-medium whitespace-nowrap transition">
      {children}
    </Link>
  )
}