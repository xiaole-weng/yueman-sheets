import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function FileDetailLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession()

  return (
    <div className="min-h-screen bg-slate-100">
      <div className="w-full h-14 bg-gradient-to-r from-blue-900 to-blue-700 text-white flex items-center px-4 shadow">
        <span className="text-sm font-medium">{user?.username || '未登录'}</span>
        <span className="ml-2 text-xs opacity-80">
          {user?.role === 'super_admin' ? '超级管理员' : user?.role === 'admin' ? '管理员' : '普通用户'}
        </span>
      </div>
      <div className="p-3">{children}</div>
    </div>
  )
}