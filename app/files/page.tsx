'use client'
import { useEffect, useState } from 'react'

export default function FilesPage() {
  const [files, setFiles] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  async function load() {
    setLoading(true)
    try {
      const res = await fetch('/api/files')
      if (res.ok) {
        const d = await res.json()
        setFiles(d.files || [])
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">文件</h1>
        <button onClick={load} className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm">刷新</button>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">加载中…</div>
      ) : files.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">暂无文件</div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {files.map(f => (
            <a
              key={f.id}
              href={`/files/${f.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="block bg-white rounded-2xl border border-slate-200 shadow-sm p-5 hover:shadow-md transition"
            >
              <div className="font-semibold text-slate-900 truncate">{f.fileName}</div>
              <div className="text-xs text-slate-400 mt-1">{f.parseStatus || '已解析'}</div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}