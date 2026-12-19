'use client'
import { useEffect, useState } from 'react'

type UserRow = { id: number; username: string; role: string; active: boolean }

export default function AdminPage() {
  const [users, setUsers] = useState<UserRow[]>([])
  const [regOpen, setRegOpen] = useState(true)
  const [err, setErr] = useState('')

  async function load() {
    const [uRes, rRes] = await Promise.all([fetch('/api/users'), fetch('/api/settings/registration')])
    if (uRes.status === 403) { setErr('只有超级管理员可以查看用户列表'); return }
    if (uRes.ok) setUsers((await uRes.json()).users)
    if (rRes.ok) setRegOpen((await rRes.json()).open)
  }
  useEffect(() => { load() }, [])

  async function updateUser(id: number, patch: any) {
    const res = await fetch('/api/users', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...patch }) })
    if (!res.ok) alert((await res.json()).error || '操作失败')
    load()
  }
  async function toggleRegistration() {
    const res = await fetch('/api/settings/registration', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ open: !regOpen }) })
    if (!res.ok) alert((await res.json()).error || '操作失败')
    load()
  }

  if (err) return <div className="p-6 text-red-600">{err}</div>

  return (
    <div className="p-6 space-y-6">
      <h1 className="text-xl font-bold">管理</h1>
      <div className="flex items-center gap-3">
        <span>注册开关：</span>
        <button onClick={toggleRegistration} className={`px-3 py-1 rounded text-white ${regOpen ? 'bg-green-600' : 'bg-gray-400'}`}>
          {regOpen ? '已开启' : '已关闭'}
        </button>
      </div>
      <table className="min-w-full border text-sm bg-white">
        <thead className="bg-gray-50">
          <tr><th className="border p-2">ID</th><th className="border p-2">账号</th><th className="border p-2">角色</th><th className="border p-2">状态</th><th className="border p-2">操作</th></tr>
        </thead>
        <tbody>
          {users.map(u => (
            <tr key={u.id}>
              <td className="border p-2">{u.id}</td>
              <td className="border p-2">{u.username}</td>
              <td className="border p-2">
                <select value={u.role} onChange={e => updateUser(u.id, { role: e.target.value })} className="border rounded px-1">
                  <option value="user">普通用户</option>
                  <option value="admin">管理员</option>
                  <option value="super_admin">超级管理员</option>
                </select>
              </td>
              <td className="border p-2">{u.active ? '启用' : '停用'}</td>
              <td className="border p-2 space-x-2">
                <button onClick={() => { const pwd = prompt(`设置 ${u.username} 的新密码`); if (pwd) updateUser(u.id, { password: pwd }) }} className="text-blue-600">改密码</button>
                <button onClick={() => updateUser(u.id, { active: !u.active })} className="text-orange-600">{u.active ? '停用' : '启用'}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}