'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

export default function FilesPage() {
  const router = useRouter()
  const [files, setFiles] = useState<any[]>([])
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function load() {
    const res = await fetch('/api/files')
    if (res.ok) setFiles((await res.json()).files || [])
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    if (!files.some(f => f.parseStatus === 'parsing')) return
    const t = setInterval(load, 2000)
    return () => clearInterval(t)
  }, [files])

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setLoading(true)
    setMsg('')
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/files', { method: 'POST', body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        alert(data.error || '上传失败')
        return
      }
      setMsg('上传成功，正在解析…')
      if (data.parseStatus === 'pending' || data.parseStatus !== 'done') {
        fetch(`/api/files/${data.fileId}/parse`, { method: 'POST' }).catch(() => {})
      }
      await load()
      const targetId = data.fileId ?? data.file?.id ?? data.id
      if (targetId) {
        router.push(`/files/${targetId}`)
      }
    } catch (err: any) {
      alert('上传失败：' + (err?.message || '网络错误'))
    } finally {
      setLoading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function del(id: number) {
    if (!confirm('确认删除？')) return
    const res = await fetch(`/api/files/${id}`, { method: 'DELETE' })
    if (res.ok) load()
  }

  async function logout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
    } catch {}
    window.location.href = '/login'
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-4xl mx-auto p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">我的文件</h1>
          <button onClick={logout} className="text-sm border border-red-300 text-red-600 px-3 py-1.5 rounded-lg bg-white">
            退出登录
          </button>
        </div>

        <div className="border border-dashed border-slate-300 rounded-xl p-4 bg-white flex items-center gap-3">
          <input ref={inputRef} type="file" accept=".xlsx,.xls,.zip" onChange={upload} disabled={loading} />
          {loading && <span className="text-sm text-blue-600">上传中…</span>}
        </div>

        {msg && <div className="border border-green-200 rounded-lg p-2 bg-green-50 text-green-800 text-sm">{msg}</div>}

        <ul className="space-y-2">
          {files.map(f => (
            <li key={f.id} className="border border-slate-200 rounded-lg p-3 bg-white flex items-center justify-between">
              <div>
                <Link
                  href={`/files/${f.id}`}
                  className="text-blue-600 font-medium hover:underline"
                  onClick={e => e.stopPropagation()}
                >
                  {f.fileName}
                </Link>
                <div className="text-xs text-gray-500">
                  {f.parseStatus === 'parsing' ? '解析中…' : f.parseStatus === 'error' ? '解析失败' : ''}
                </div>
              </div>
              <div className="flex gap-3 items-center">
                <a href={`/api/export/${f.id}`} className="text-blue-600 text-sm" onClick={e => e.stopPropagation()}>导出</a>
                <button onClick={() => del(f.id)} className="text-red-500 text-sm">删除</button>
              </div>
            </li>
          ))}
          {files.length === 0 && (
            <li className="text-sm text-slate-400 text-center py-6">暂无文件，请上传 Excel</li>
          )}
        </ul>
      </div>
    </div>
  )
}