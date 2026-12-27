import './globals.css'
import Link from 'next/link'
import { getSession } from '@/lib/auth'
import SidebarCalendar from '@/components/SidebarCalendar'

export const metadata = {
  title: '云端表格',
  icons: { icon: '/icon.ico' },
}
export const dynamic = 'force-dynamic'

const MENU = [
  { label: '首页', href: '/', newTab: false },
  { label: '文件', href: '/files', newTab: false },
  { label: '个人日志+黑名单', href: '/api/sso/redirect?to=log', newTab: true },
  { label: '费用明细+月满', href: '/api/sso/redirect?to=fee', newTab: true },
  { label: '共享', href: '/share', newTab: false },
]

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession()

  if (!user) {
    return (
      <html lang="zh-CN">
        <body className="min-h-screen bg-slate-50 text-slate-900">
          <header className="sticky top-0 z-50 bg-gradient-to-r from-blue-900 to-blue-700 text-white shadow-md">
            <div className="w-full px-4 h-16 flex items-center justify-end gap-3">
              <Link href="/register" className="px-3 py-2 rounded-lg hover:bg-white/10 text-sm font-medium">注册</Link>
              <Link href="/login" className="px-4 py-1.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-sm font-semibold">登录</Link>
            </div>
          </header>
          <main className="w-full p-4">{children}</main>
        </body>
      </html>
    )
  }

  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-slate-100 text-slate-900">
        <div className="flex min-h-screen">
          <aside id="app-sidebar" className="w-56 shrink-0 bg-white border-r border-slate-200 flex flex-col shadow-sm">
            <div className="p-4 flex flex-col items-center border-b border-slate-100">
              <div className="w-20 h-20 rounded-full bg-slate-100 overflow-hidden flex items-center justify-center shadow-inner">
                <img src="/icon.ico" alt="avatar" className="w-14 h-14 object-contain" />
              </div>
              <div className="mt-2 font-semibold text-slate-800">{user.username}</div>
              <div className="text-xs text-slate-500">
                {user.role === 'super_admin' ? '超级管理员' : user.role === 'admin' ? '管理员' : '普通用户'}
              </div>
            </div>

            <nav className="flex-1 p-3 space-y-1">
              {MENU.map(m => (
                <a
                  key={m.href}
                  href={m.href}
                  target={m.newTab ? '_blank' : undefined}
                  rel={m.newTab ? 'noopener noreferrer' : undefined}
                  className="block px-3 py-2 rounded-lg hover:bg-blue-50 text-slate-700 text-sm font-medium transition"
                >
                  {m.label}
                </a>
              ))}
              {user.role === 'super_admin' && (
                <Link href="/admin" className="block px-3 py-2 rounded-lg hover:bg-blue-50 text-slate-700 text-sm font-medium transition">
                  管理
                </Link>
              )}
            </nav>

            <div className="p-3 border-t border-slate-100">
              <form action="/api/auth/logout" method="post">
                <button className="w-full px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition">
                  退出登录
                </button>
              </form>
            </div>
          </aside>

          <main id="app-main" className="flex-1 min-w-0 p-4">
            <div className="flex justify-end mb-4">
              <SidebarCalendar />
            </div>
            {children}
          </main>
        </div>
      </body>
    </html>
  )
}