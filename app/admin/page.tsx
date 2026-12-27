'use client'
import { useEffect, useMemo, useState } from 'react'

type UserRow = { id: number; username: string; role: string; active: boolean; createdAt?: string }

const ROLE_META: Record<string, { label: string; className: string }> = {
  super_admin: { label: '超级管理员', className: 'bg-purple-50 text-purple-700 border-purple-200' },
  admin: { label: '管理员', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  user: { label: '普通用户', className: 'bg-slate-50 text-slate-600 border-slate-200' },
}

export default function AdminPage() {
  const [users, setUsers] = useState<UserRow[]>([])
  const [regOpen, setRegOpen] = useState(true)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [err, setErr] = useState('')
  const [keyword, setKeyword] = useState('')

  async function load() {
    setLoading(true)
    setErr('')
    try {
      const [uRes, rRes] = await Promise.all([fetch('/api/users', { cache: 'no-store' }), fetch('/api/settings/registration', { cache: 'no-store' })])
      if (uRes.status === 403) { setErr('只有超级管理员可以进入管理页面'); return }
      if (uRes.ok) {
        const d: any = await uRes.json().catch(() => ({}))
        setUsers(Array.isArray(d?.users) ? d.users : [])
      }
      if (rRes.ok) {
        const d: any = await rRes.json().catch(() => ({}))
        setRegOpen(Boolean(d?.open))
      }
    } catch {
      setErr('加载失败，请刷新重试')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  async function updateUser(id: number, patch: any) {
    setBusyId(id)
    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...patch }),
      })
      const data: any = await res.json().catch(() => ({}))
      if (!res.ok) alert(data?.error || '操作失败')
    } finally {
      setBusyId(null)
      load()
    }
  }

  async function deleteUser(target: UserRow) {
    if (!confirm(`确定删除用户「${target.username}」？\n删除后该账号无法登录，其上传文件也会从列表移除。`)) return
    setBusyId(target.id)
    try {
      const res = await fetch(`/api/users?id=${target.id}`, { method: 'DELETE' })
      const data: any = await res.json().catch(() => ({}))
      if (!res.ok) alert(data?.error || '删除失败')
    } finally {
      setBusyId(null)
      load()
    }
  }

  async function toggleRegistration() {
    const res = await fetch('/api/settings/registration', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ open: !regOpen }),
    })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok) { alert(data?.error || '操作失败'); return }
    load()
  }

  const stats = useMemo(() => ({
    total: users.length,
    admins: users.filter(u => u.role === 'admin' || u.role === 'super_admin').length,
    active: users.filter(u => u.active).length,
    inactive: users.filter(u => !u.active).length,
  }), [users])

  const visible = useMemo(() => {
    const k = keyword.trim().toLowerCase()
    if (!k) return users
    return users.filter(u => u.username.toLowerCase().includes(k) || String(u.id) === k)
  }, [users, keyword])

  if (err) {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">{err}</div>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto p-4 space-y-5">
      <div className="rounded-2xl bg-gradient-to-r from-blue-900 via-blue-800 to-indigo-700 text-white px-6 py-5 shadow-lg">
        <div className="text-2xl font-bold">管理控制台</div>
        <div className="text-sm text-blue-100 mt-1">管理注册开关、用户角色与账号数据</div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: '用户总数', value: stats.total, tone: 'from-blue-500 to-blue-600' },
          { label: '管理员', value: stats.admins, tone: 'from-indigo-500 to-indigo-600' },
          { label: '启用账号', value: stats.active, tone: 'from-emerald-500 to-emerald-600' },
          { label: '停用账号', value: stats.inactive, tone: 'from-amber-500 to-amber-600' },
        ].map(card => (
          <div key={card.label} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-3">
            <span className={`w-10 h-10 rounded-xl bg-gradient-to-br ${card.tone} text-white flex items-center justify-center font-bold`}>
              {card.value}
            </span>
            <div>
              <div className="text-xs text-slate-500">{card.label}</div>
              <div className="text-lg font-bold text-slate-900">{card.value}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-slate-800">注册开关</div>
          <div className="text-xs text-slate-500 mt-0.5">{regOpen ? '当前允许新用户注册' : '注册已关闭，登录页不显示注册入口'}</div>
        </div>
        <button
          onClick={toggleRegistration}
          className={`px-4 py-2 rounded-xl text-sm font-semibold text-white transition ${regOpen ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-400 hover:bg-slate-500'}`}
        >
          {regOpen ? '已开启 · 点击关闭' : '已关闭 · 点击开启'}
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100">
          <div className="text-sm font-semibold text-slate-800">用户列表</div>
          <div className="flex items-center gap-2">
            <input
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索账号或 ID"
              className="w-48 border border-slate-300 rounded-lg px-3 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <button onClick={load} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm text-slate-600 hover:bg-slate-50">刷新</button>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">加载中…</div>
        ) : visible.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">没有匹配的用户</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">ID</th>
                  <th className="px-4 py-3 text-left font-semibold">账号</th>
                  <th className="px-4 py-3 text-left font-semibold">角色</th>
                  <th className="px-4 py-3 text-left font-semibold">状态</th>
                  <th className="px-4 py-3 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(u => {
                  const meta = ROLE_META[u.role] || ROLE_META.user
                  const disabled = busyId === u.id
                  return (
                    <tr key={u.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-slate-400">{u.id}</td>
                      <td className="px-4 py-3 font-semibold text-slate-800">{u.username}</td>
                      <td className="px-4 py-3">
                        <select
                          value={u.role}
                          disabled={disabled}
                          onChange={e => updateUser(u.id, { role: e.target.value })}
                          className="border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white"
                        >
                          <option value="user">普通用户</option>
                          <option value="admin">管理员</option>
                          <option value="super_admin">超级管理员</option>
                        </select>
                        <span className={`ml-2 inline-flex px-2 py-0.5 rounded-full border text-[11px] font-semibold ${meta.className}`}>{meta.label}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${u.active ? 'text-emerald-600' : 'text-slate-400'}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${u.active ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                          {u.active ? '启用' : '停用'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            disabled={disabled}
                            onClick={() => { const pwd = prompt(`设置 ${u.username} 的新密码`); if (pwd) updateUser(u.id, { password: pwd }) }}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                          >
                            改密码
                          </button>
                          {u.role !== 'super_admin' && (
                            <button
                              disabled={disabled}
                              onClick={() => updateUser(u.id, { active: !u.active })}
                              className={`px-2.5 py-1 rounded-lg border text-xs disabled:opacity-50 ${u.active ? 'border-amber-200 text-amber-700 hover:bg-amber-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'}`}
                            >
                              {u.active ? '停用' : '启用'}
                            </button>
                          )}
                          {u.role !== 'super_admin' && (
                            <button
                              disabled={disabled}
                              onClick={() => deleteUser(u)}
                              className="px-2.5 py-1 rounded-lg border border-red-200 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                            >
                              删除
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
