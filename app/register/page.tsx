'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function Register() {
  const [u, setU] = useState('')
  const [p, setP] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<boolean | null>(null)
  const r = useRouter()

  useEffect(() => {
    fetch('/api/settings/registration')
      .then(res => res.ok ? res.json() : { open: false })
      .then((d: any) => setOpen(Boolean(d?.open)))
      .catch(() => setOpen(false))
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (loading) return
    setError('')
    if (!u.trim() || !p) { setError('请填写账号和密码'); return }
    setLoading(true)
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u.trim(), password: p }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || '注册失败')
        return
      }
      r.push('/login?registered=1')
    } catch {
      setError('网络错误，请重试')
    } finally {
      setLoading(false)
    }
  }

  if (open === false) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4">
        <div className="w-[380px] bg-white rounded-2xl shadow-xl p-8 text-center space-y-3 border border-slate-100">
          <div className="text-xl font-bold text-slate-900">注册已关闭</div>
          <div className="text-sm text-slate-500">当前系统未开放注册，请联系管理员开通账号。</div>
          <a href="/login" className="inline-block mt-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">返回登录</a>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center">
      <form onSubmit={submit} autoComplete="off" className="w-[380px] bg-white rounded-2xl shadow-xl p-8 space-y-5 border border-slate-100">
        <div className="flex flex-col items-center gap-2">
          <img src="/icon.ico" alt="云端" className="w-16 h-16 rounded-2xl object-contain" />
          <div className="text-2xl font-bold">注册账号</div>
          <div className="text-sm text-slate-500">注册成功后请返回登录页登录</div>
        </div>
        {error && <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>}
        <div className="space-y-1">
          <label className="text-sm text-slate-700">用户名</label>
          <input
            value={u}
            onChange={e => setU(e.target.value)}
            placeholder="仅支持中文或英文字母"
            autoComplete="off"
            className="w-full border border-slate-300 rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm text-slate-700">密码</label>
          <input
            type="password"
            value={p}
            onChange={e => setP(e.target.value)}
            placeholder="请输入密码"
            autoComplete="new-password"
            className="w-full border border-slate-300 rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
          />
        </div>
        <button type="submit" disabled={loading} className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg py-2.5 font-semibold transition">
          {loading ? '注册中…' : '注册'}
        </button>
        <a href="/login" className="block text-center text-sm text-slate-500 hover:text-blue-600">已有账号？返回登录</a>
      </form>
    </div>
  )
}
