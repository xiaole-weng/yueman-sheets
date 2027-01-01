import './globals.css'
import Link from 'next/link'
import { getSession, registrationOpen } from '@/lib/auth'
import SidebarNav from '@/components/SidebarNav'
import SidebarProfile from '@/components/SidebarProfile'
import SessionKeepAlive from '@/components/SessionKeepAlive'
import AnnouncementGate from '@/components/AnnouncementGate'
import OnlineHeartbeat from '@/components/OnlineHeartbeat'
import { prisma } from '@/lib/db'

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
  const [avatarRow, canRegister] = await Promise.all([
    user ? prisma.user.findUnique({ where: { id: user.id }, select: { avatarData: true } }) : Promise.resolve(null),
    registrationOpen(),
  ])
  const avatarData = avatarRow?.avatarData || null

  if (!user) {
    return (
      <html lang="zh-CN">
        <body className="min-h-screen bg-slate-50 text-slate-900">
          <header className="sticky top-0 z-50 bg-gradient-to-r from-blue-900 to-blue-700 text-white shadow-md">
            <div className="w-full px-4 h-16 flex items-center justify-end gap-3">
              {canRegister && (
                <Link href="/register" className="px-3 py-2 rounded-lg hover:bg-white/10 text-sm font-medium">注册</Link>
              )}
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
        <SessionKeepAlive />
        <OnlineHeartbeat />
        <AnnouncementGate role={user.role} />
        <div className="flex min-h-screen">
          <aside id="app-sidebar" className="sticky top-0 h-screen w-64 shrink-0 bg-white border-r border-slate-200/80 flex flex-col shadow-[4px_0_24px_rgba(15,23,42,0.04)]">
            <div className="relative px-5 py-6 border-b border-slate-100">
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-400" />
              <SidebarProfile username={user.username} role={user.role} initialAvatar={avatarData} />
            </div>

            <SidebarNav items={MENU} showAdmin={user.role === 'super_admin'} />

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