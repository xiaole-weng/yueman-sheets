import Link from 'next/link'
import { getSession } from '@/lib/auth'
import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const user = await getSession()
  if (user) redirect('/share')

  return (
    <div className="max-w-md mx-auto mt-24 bg-white rounded-2xl shadow-lg border border-slate-100 p-8 text-center">
      <h1 className="text-2xl font-bold mb-2">云端表格</h1>
      <p className="text-slate-500 mb-6">请先登录后使用</p>
      <Link href="/login" className="inline-block bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg font-medium">
        去登录
      </Link>
    </div>
  )
}