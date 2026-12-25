'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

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
      router.push('/share')
      router.refresh()
    } catch {
      setError('网络错误，请重试')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <form onSubmit={onSubmit} className="w-[380px] bg-white rounded-2xl shadow-lg p-8 space-y-5">
        <div className="flex flex-col items-center gap-2">
          <img
            src="/icon.ico"
            alt="云端"
            className="w-16 h-16 rounded-2xl object-contain"
            onError={e => {
              const el = e.currentTarget
              el.style.display = 'none'
              const svg = el.nextElementSibling as HTMLElement | null
              if (svg) svg.style.display = 'block'
            }}
          />
          <svg viewBox="0 0 64 64" className="w-16 h-16 hidden" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect width="64" height="64" rx="14" fill="#c81e1e" />
            <path d="M18 42a11 11 0 0 1 2.2-21.8A15 15 0 0 1 49 24.5 9.5 9.5 0 0 1 47.5 43H18Z" fill="#fff" />
            <circle cx="27" cy="35" r="3.2" fill="#c81e1e" />
            <circle cx="38" cy="35" r="3.2" fill="#c81e1e" />
          </svg>
          <div className="text-2xl font-bold text-slate-900">云端</div>
          <div className="text-sm text-slate-500">登录后管理客户表格</div>
        </div>

        {error && <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">{error}</div>}

        <div className="space-y-1">
          <label className="text-sm text-slate-700">用户名</label>
          <input
            value={username}
            onChange={e => setUsername(e.target.value)}
            placeholder="请输入用户名"
            autoComplete="username"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm text-slate-700">密码</label>
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="请输入密码"
            autoComplete="current-password"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg py-2.5 font-medium"
        >
          {loading ? '登录中…' : '登录'}
        </button>
      </form>
    </div>
  )
}