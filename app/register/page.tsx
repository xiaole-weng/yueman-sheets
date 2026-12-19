'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function Register() {
  const [u, setU] = useState('')
  const [p, setP] = useState('')
  const r = useRouter()

  async function submit() {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p }),
    })
    if (res.ok) r.push('/files')
    else alert((await res.json()).error)
  }

  return (
    <div className="max-w-sm mx-auto mt-20 space-y-3">
      <h1 className="text-xl font-bold">注册</h1>
      <input className="border p-2 w-full" placeholder="账号（仅文字）" value={u} onChange={e => setU(e.target.value)} />
      <input className="border p-2 w-full" placeholder="密码" type="password" value={p} onChange={e => setP(e.target.value)} />
      <button className="bg-blue-600 text-white px-4 py-2 rounded" onClick={submit}>注册</button>
    </div>
  )
}