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
      <body className="min-h-screen bg-gray-50">
        <header className="sticky top-0 z-50 bg-blue-900 text-white shadow">
          <div className="flex items-center gap-1 px-4 h-14">
            {user && (
              <>
                <NavLink href="/share">共享</NavLink>
                <NavLink href="/files">文件</NavLink>
                {EXTERNAL_TABS.map(t => (
                  <a
                    key={t.href}
                    href={t.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded hover:bg-blue-800 text-base md:text-lg font-medium whitespace-nowrap"
                  >
                    {t.label}
                  </a>
                ))}
                {user.role === 'super_admin' && <NavLink href="/admin">管理</NavLink>}
              </>
            )}
            <div className="ml-auto flex items-center gap-2">
              {user ? (
                <>
                  <span className="text-sm opacity-90">{user.username}</span>
                  <form action="/api/auth/logout" method="post">
                    <button className="px-4 py-2 rounded bg-blue-700 hover:bg-blue-600 text-base">退出</button>
                  </form>
                </>
              ) : (
                <>
                  <NavLink href="/register">注册</NavLink>
                  <NavLink href="/login">登录</NavLink>
                </>
              )}
            </div>
          </div>
        </header>
        <main className="p-4">{children}</main>
      </body>
    </html>
  )
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="px-4 py-2 rounded hover:bg-blue-800 text-base md:text-lg font-medium whitespace-nowrap">
      {children}
    </Link>
  )
}