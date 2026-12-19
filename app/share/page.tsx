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

  async function load() {
    const [sRes, fRes, meRes] = await Promise.all([
      fetch('/api/share'), fetch('/api/files'), fetch('/api/auth/me'),
    ])
    if (sRes.ok) setItems((await sRes.json()).items)
    if (fRes.ok) setFiles((await fRes.json()).files)
    if (meRes.ok) {
      const me = (await meRes.json()).user
      setIsAdmin(me?.role === 'admin' || me?.role === 'super_admin')
    }
  }
  useEffect(() => { load() }, [])

  async function add() {
    if (!title) return
    const res = await fetch('/api/share', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, type, url: type === 'link' ? url : undefined, fileId: type === 'file' ? Number(fileId) : undefined, note }),
    })
    if (!res.ok) return alert((await res.json()).error || '失败')
    setTitle(''); setUrl(''); setFileId(''); setNote('')
    load()
  }

  return (
    <div className="p-6 space-y-4 max-w-4xl">
      <h1 className="text-xl font-bold">共享</h1>
      {isAdmin && (
        <div className="border rounded p-3 bg-white space-y-2">
          <input className="border p-2 w-full" placeholder="标题" value={title} onChange={e => setTitle(e.target.value)} />
          <select className="border p-2 w-full" value={type} onChange={e => setType(e.target.value)}>
            <option value="link">网站 / 软件链接</option>
            <option value="file">已上传的文件</option>
          </select>
          {type === 'link' ? (
            <input className="border p-2 w-full" placeholder="https://..." value={url} onChange={e => setUrl(e.target.value)} />
          ) : (
            <select className="border p-2 w-full" value={fileId} onChange={e => setFileId(e.target.value)}>
              <option value="">选择文件</option>
              {files.map(f => <option key={f.id} value={f.id}>{f.fileName}</option>)}
            </select>
          )}
          <input className="border p-2 w-full" placeholder="备注" value={note} onChange={e => setNote(e.target.value)} />
          <button onClick={add} className="bg-blue-600 text-white px-3 py-1 rounded">发布</button>
        </div>
      )}
      <ul className="space-y-2">
        {items.map(it => (
          <li key={it.id} className="border rounded p-3 bg-white flex items-center justify-between">
            <div>
              <div className="font-medium">{it.title}</div>
              {it.note && <div className="text-sm text-gray-500">{it.note}</div>}
            </div>
            <div>
              {it.type === 'link' && it.url && <a href={it.url} target="_blank" rel="noreferrer" className="text-blue-600 text-sm">打开链接</a>}
              {it.type === 'file' && it.fileId && <a href={`/api/files/${it.fileId}`} className="text-blue-600 text-sm">查看文件</a>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}