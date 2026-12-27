'use client'
import { useEffect, useRef, useState } from 'react'

type FileItem = {
  id: number
  fileName: string
  fileType?: string
  size?: number
  parseStatus?: string
  parsed?: boolean
  createdAt?: string
}

export default function FilesPage() {
  const [files, setFiles] = useState<FileItem[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function load() {
    setLoading(true)
    try {
      const res = await fetch('/api/files')
      if (res.ok) {
        const d = await res.json().catch(() => ({}))
        setFiles(Array.isArray(d.files) ? d.files : [])
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', f)
      const res = await fetch('/api/files', { method: 'POST', body: fd })
      if (!res.ok) {
        const t = await res.text().catch(() => '')
        alert('上传失败：' + t)
        return
      }
      const d = await res.json().catch(() => ({}))
      // 上传成功后触发解析
      if (d?.file?.id) {
        await fetch(`/api/files/${d.file.id}/parse`, { method: 'POST' }).catch(() => {})
      }
      await load()
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function onDelete(id: number, name: string) {
    if (!confirm(`确定删除文件「${name}」？`)) return
    const res = await fetch(`/api/files/${id}`, { method: 'DELETE' })
    if (!res.ok) {
      const t = await res.text().catch(() => '')
      alert('删除失败：' + t)
      return
    }
    await load()
  }

  function onExport(id: number, name: string) {
    const url = `/api/export/${id}`
    const a = document.createElement('a')
    a.href = url
    a.download = name.replace(/\.(xlsx|xls)$/i, '') + '_导出.xlsx'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">文件</h1>
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.zip"
            className="hidden"
            onChange={onUpload}
          />
          <button
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium"
          >
            {uploading ? '上传中…' : '上传文件'}
          </button>
          <button
            onClick={load}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm"
          >
            刷新
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">加载中…</div>
      ) : files.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">暂无文件</div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {files.map(f => (
            <div key={f.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 hover:shadow-md transition">
              <a
                href={`/files/${f.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block"
              >
                <div className="font-semibold text-slate-900 truncate" title={f.fileName}>{f.fileName}</div>
                <div className="text-xs text-slate-400 mt-1">{f.parseStatus || (f.parsed ? 'done' : 'pending')}</div>
              </a>

              <div className="mt-3 flex items-center gap-2">
                <button
                  onClick={() => onExport(f.id, f.fileName)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                >
                  导出 Excel
                </button>
                <button
                  onClick={() => onDelete(f.id, f.fileName)}
                  className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-medium text-red-600"
                >
                  删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}