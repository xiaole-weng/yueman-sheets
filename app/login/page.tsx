'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get('registered') === '1') {
        setNotice('注册成功，请使用新账号登录')
      }
    } catch {}
  }, [])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || '登录失败')
        return
      }
      try { sessionStorage.setItem('wb_tab_active', '1') } catch {}
      router.push('/')
      router.refresh()
    } catch {
      setError('网络错误，请重试')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center">
      <form onSubmit={onSubmit} autoComplete="off" className="w-[380px] bg-white rounded-2xl shadow-xl p-8 space-y-5 border border-slate-100">
        <div className="flex flex-col items-center gap-2">
          <img src="/icon.ico" alt="云端" className="w-16 h-16 rounded-2xl object-contain" />
          <div className="text-2xl font-bold">云端</div>
          <div className="text-sm text-slate-500">登录后管理客户表格</div>
        </div>
        {notice && <div className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">{notice}</div>}
        {error && <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>}
        <div className="space-y-1">
          <label className="text-sm text-slate-700">用户名</label>
          <input
            value={username}
            onChange={e => setUsername(e.target.value)}
            placeholder="请输入用户名"
            autoComplete="off"
            name="u_off"
            className="w-full border border-slate-300 rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm text-slate-700">密码</label>
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="请输入密码"
            autoComplete="new-password"
            name="p_off"
            className="w-full border border-slate-300 rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg py-2.5 font-semibold transition"
        >
          {loading ? '登录中…' : '登录'}
        </button>
      </form>
    </div>
  )
}