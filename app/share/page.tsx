'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'

export default function SharePage() {
  const [items, setItems] = useState<any[]>([])
  const [files, setFiles] = useState<any[]>([])
  const [title, setTitle] = useState('')
  const [type, setType] = useState('link')
  const [url, setUrl] = useState('')
  const [fileId, setFileId] = useState('')
  const [note, setNote] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [me, setMe] = useState<{ id: number; username: string; role: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [publishing, setPublishing] = useState(false)

  async function load() {
    setLoading(true)
    try {
      const [sRes, fRes, meRes] = await Promise.all([
        fetch('/api/share'),
        fetch('/api/files'),
        fetch('/api/auth/me'),
      ])
      if (sRes.ok) {
        const data = await sRes.json().catch(() => ({}))
        setItems(Array.isArray(data.items) ? data.items : [])
      }
      if (fRes.ok) {
        const data = await fRes.json().catch(() => ({}))
        setFiles(Array.isArray(data.files) ? data.files : [])
      }
      if (meRes.ok) {
        const data = await meRes.json().catch(() => ({}))
        const user = data.user || null
        setMe(user)
        setIsAdmin(user?.role === 'admin' || user?.role === 'super_admin')
      } else {
        setMe(null)
        setIsAdmin(false)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function add() {
    if (!title.trim()) return alert('请填写标题')
    if (type === 'link' && !url.trim()) return alert('请填写链接')
    if (type === 'file' && !fileId) return alert('请选择文件')
    setPublishing(true)
    try {
      const res = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          type,
          url: type === 'link' ? url.trim() : undefined,
          fileId: type === 'file' ? Number(fileId) : undefined,
          note: note.trim(),
        }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        alert(d.error || '发布失败')
        return
      }
      setTitle('')
      setUrl('')
      setFileId('')
      setNote('')
      await load()
    } finally {
      setPublishing(false)
    }
  }

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
          加载中…
        </div>
      </div>
    )
  }

  if (!me) {
    return (
      <div className="max-w-md mx-auto mt-24 bg-white rounded-2xl shadow-lg border border-slate-100 p-8 text-center">
        <h1 className="text-xl font-bold mb-2">请先登录</h1>
        <p className="text-slate-500 mb-5">登录后查看共享内容</p>
        <Link href="/login" className="inline-block bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-lg font-medium transition">
          去登录
        </Link>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">共享</h1>
          <p className="text-sm text-slate-500 mt-1">欢迎，{me.username}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/files" className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition">
            进入文件
          </Link>
        </div>
      </div>

      {isAdmin && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-700">发布共享</div>
          <input
            className="border border-slate-300 rounded-lg p-2.5 w-full outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
            placeholder="标题"
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
          <select
            className="border border-slate-300 rounded-lg p-2.5 w-full outline-none focus:border-blue-500"
            value={type}
            onChange={e => setType(e.target.value)}
          >
            <option value="link">网站 / 软件链接</option>
            <option value="file">已上传的文件</option>
          </select>
          {type === 'link' ? (
            <input
              className="border border-slate-300 rounded-lg p-2.5 w-full outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
              placeholder="https://..."
              value={url}
              onChange={e => setUrl(e.target.value)}
            />
          ) : (
            <select
              className="border border-slate-300 rounded-lg p-2.5 w-full outline-none focus:border-blue-500"
              value={fileId}
              onChange={e => setFileId(e.target.value)}
            >
              <option value="">选择文件</option>
              {files.map(f => (
                <option key={f.id} value={f.id}>{f.fileName}</option>
              ))}
            </select>
          )}
          <input
            className="border border-slate-300 rounded-lg p-2.5 w-full outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
            placeholder="备注"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
          <div className="flex justify-end">
            <button
              onClick={add}
              disabled={publishing}
              className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-5 py-2 rounded-lg font-medium transition"
            >
              {publishing ? '发布中…' : '发布'}
            </button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
          暂无共享内容
        </div>
      ) : (
        <ul className="grid gap-3">
          {items.map(it => (
            <li key={it.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex items-center justify-between gap-4 hover:shadow-md transition">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 truncate">{it.title}</div>
                {it.note && <div className="text-sm text-slate-500 mt-1 break-words">{it.note}</div>}
              </div>
              <div className="shrink-0">
                {it.type === 'link' && it.url && (
                  <a href={it.url} target="_blank" rel="noreferrer" className="text-blue-600 hover:text-blue-700 text-sm font-medium">
                    打开链接 →
                  </a>
                )}
                {it.type === 'file' && it.fileId && (
                  <a href={`/api/files/${it.fileId}`} className="text-blue-600 hover:text-blue-700 text-sm font-medium">
                    查看文件 →
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}