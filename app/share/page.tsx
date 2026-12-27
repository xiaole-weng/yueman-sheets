'use client'
import { useEffect, useState } from 'react'

export default function SharePage() {
  const [items, setItems] = useState<any[]>([])

  async function load() {
    const res = await fetch('/api/share')
    if (res.ok) {
      const d = await res.json().catch(() => ({}))
      setItems(Array.isArray(d.items) ? d.items : [])
    }
  }

  useEffect(() => { load() }, [])

  if (items.length === 0) return <div className="p-4" />

  return (
    <div className="max-w-5xl mx-auto p-4 space-y-3">
      <h1 className="text-2xl font-bold text-slate-900">共享的内容显示</h1>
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
    </div>
  )
}