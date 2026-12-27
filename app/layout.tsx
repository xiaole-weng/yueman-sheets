import './globals.css'
import Link from 'next/link'
import { getSession } from '@/lib/auth'

export const metadata = {
  title: '云端表格',
  icons: { icon: '/icon.ico' },
}
export const dynamic = 'force-dynamic'

const MENU = [
  { label: '首页', mark: '首', href: '/', newTab: false },
  { label: '文件', mark: '文', href: '/files', newTab: false },
  { label: '个人日志+黑名单', mark: '志', href: '/api/sso/redirect?to=log', newTab: true },
  { label: '费用明细+月满', mark: '费', href: '/api/sso/redirect?to=fee', newTab: true },
  { label: '共享', mark: '享', href: '/share', newTab: false },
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
          <aside id="app-sidebar" className="sticky top-0 h-screen w-64 shrink-0 bg-white border-r border-slate-200/80 flex flex-col shadow-[4px_0_24px_rgba(15,23,42,0.04)]">
            <div className="relative px-5 py-6 border-b border-slate-100">
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-400" />
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shadow-sm">
                  <img src="/icon.ico" alt="系统图标" className="w-9 h-9 object-contain" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold text-slate-800">{user.username}</div>
                  <div className="inline-flex mt-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-medium">
                    {user.role === 'super_admin' ? '超级管理员' : user.role === 'admin' ? '管理员' : '普通用户'}
                  </div>
                </div>
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-5">
              <div className="px-3 pb-2 text-[11px] font-semibold tracking-[0.18em] text-slate-400">工作空间</div>
              <div className="space-y-1.5">
                {MENU.map(m => (
                  <a
                    key={m.href}
                    href={m.href}
                    target={m.newTab ? '_blank' : undefined}
                    rel={m.newTab ? 'noopener noreferrer' : undefined}
                    className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-600 hover:bg-blue-50 hover:text-blue-700 transition-all duration-150"
                  >
                    <span className="w-9 h-9 shrink-0 rounded-lg bg-slate-100 text-slate-500 group-hover:bg-white group-hover:text-blue-600 flex items-center justify-center text-xs font-semibold shadow-sm transition-colors">
                      {m.mark}
                    </span>
                    <span className="text-sm font-medium">{m.label}</span>
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-transparent group-hover:bg-blue-500 transition-colors" />
                  </a>
                ))}
                {user.role === 'super_admin' && (
                  <Link href="/admin" className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-600 hover:bg-blue-50 hover:text-blue-700 transition-all duration-150">
                    <span className="w-9 h-9 shrink-0 rounded-lg bg-slate-100 text-slate-500 group-hover:bg-white group-hover:text-blue-600 flex items-center justify-center text-xs font-semibold shadow-sm transition-colors">管</span>
                    <span className="text-sm font-medium">管理</span>
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-transparent group-hover:bg-blue-500 transition-colors" />
                  </Link>
                )}
              </div>
            </nav>

            <div className="p-4 border-t border-slate-100">
              <form action="/api/auth/logout" method="post">
                <button className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 hover:bg-red-50 hover:border-red-100 hover:text-red-600 text-sm font-medium transition-colors">
                  退出登录
                </button>
              </form>
            </div>
          </aside>

          <main id="app-main" className="flex-1 min-w-0 p-4">{children}</main>
        </div>
      </body>
    </html>
  )
}