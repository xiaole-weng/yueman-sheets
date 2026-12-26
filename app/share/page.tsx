'use client'
import { useEffect, useState } from 'react'

export default function SharePage() {
  const [items, setItems] = useState<any[]>([])
  const [files, setFiles] = useState<any[]>([])
  const [title, setTitle] = useState('')
  const [type, setType] = useState('link')
  const [url, setUrl] = useState('')
  const [fileId, setFileId] = useState('')
  const [note, setNote] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [me, setMe] = useState<any>(null)
  const [now, setNow] = useState('')

  async function load() {
    const [sRes, fRes, meRes] = await Promise.all([
      fetch('/api/share'), fetch('/api/files'), fetch('/api/auth/me'),
    ])
    if (sRes.ok) {
      const d = await sRes.json().catch(() => ({}))
      setItems(Array.isArray(d.items) ? d.items : [])
    }
    if (fRes.ok) {
      const d = await fRes.json().catch(() => ({}))
      setFiles(Array.isArray(d.files) ? d.files : [])
    }
    if (meRes.ok) {
      const d = await meRes.json().catch(() => ({}))
      const user = d.user || null
      setMe(user)
      setIsAdmin(user?.role === 'admin' || user?.role === 'super_admin')
    }
  }

  useEffect(() => { load() }, [])
  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toLocaleString('zh-CN', { hour12: false })), 1000)
    setNow(new Date().toLocaleString('zh-CN', { hour12: false }))
    return () => clearInterval(t)
  }, [])

  async function add() {
    if (!title.trim()) return alert('请填写标题')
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
    setTitle(''); setUrl(''); setFileId(''); setNote('')
    load()
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">共享的内容显示</h1>
          <div className="text-xs text-slate-500 mt-1">北京时间：{now}</div>
        </div>
        <a href="/files" target="_blank" rel="noopener noreferrer" className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium">
          进入文件
        </a>
      </div>

      {isAdmin && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-700">发布共享</div>
          <input className="border border-slate-300 rounded-lg p-2.5 w-full" placeholder="标题" value={title} onChange={e => setTitle(e.target.value)} />
          <select className="border border-slate-300 rounded-lg p-2.5 w-full" value={type} onChange={e => setType(e.target.value)}>
            <option value="link">网站 / 软件链接</option>
            <option value="file">已上传的文件</option>
          </select>
          {type === 'link' ? (
            <input className="border border-slate-300 rounded-lg p-2.5 w-full" placeholder="https://..." value={url} onChange={e => setUrl(e.target.value)} />
          ) : (
            <select className="border border-slate-300 rounded-lg p-2.5 w-full" value={fileId} onChange={e => setFileId(e.target.value)}>
              <option value="">选择文件</option>
              {files.map(f => <option key={f.id} value={f.id}>{f.fileName}</option>)}
            </select>
          )}
          <input className="border border-slate-300 rounded-lg p-2.5 w-full" placeholder="备注" value={note} onChange={e => setNote(e.target.value)} />
          <div className="flex justify-end">
            <button onClick={add} className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-lg font-medium">发布</button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">暂无共享内容</div>
      ) : (
        <ul className="grid gap-3">
          {items.map(it => (
            <li key={it.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex items-center justify-between gap-4">
              <div>
                <div className="font-semibold text-slate-900">{it.title}</div>
                {it.note && <div className="text-sm text-slate-500 mt-1">{it.note}</div>}
              </div>
              <div>
                {it.type === 'link' && it.url && <a href={it.url} target="_blank" rel="noreferrer" className="text-blue-600 text-sm">打开链接 →</a>}
                {it.type === 'file' && it.fileId && <a href={`/api/files/${it.fileId}`} target="_blank" rel="noreferrer" className="text-blue-600 text-sm">查看文件 →</a>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}