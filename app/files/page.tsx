'use client'
import { useEffect, useRef, useState } from 'react'

type FileItem = {
  id: number
  ownerId: number
  ownerName?: string
  fileName: string
  size?: number
  createdAt?: string
  parseStatus?: string
  parsed?: boolean
  canDelete?: boolean
}

export default function FilesPage() {
  const [files, setFiles] = useState<FileItem[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [owners, setOwners] = useState<Array<{ id: number; username: string }>>([])
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/files', { cache: 'no-store' })
      const d: any = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d?.error || '文件列表加载失败')
      setFiles(Array.isArray(d?.files) ? d.files : [])
      setIsAdmin(Boolean(d?.canViewAll))
      setOwners(Array.isArray(d?.owners) ? d.owners : [])
    } catch (e: any) {
      setError(e?.message || '文件列表加载失败，请刷新重试')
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
        alert('上传失败：' + (await res.text().catch(() => '')))
        return
      }
      const d: any = await res.json().catch(() => ({}))
      if (d?.fileId) {
        await fetch(`/api/files/${d.fileId}/parse`, { method: 'POST' }).catch(() => {})
      }
      await load()
    } catch {
      alert('上传失败，请检查网络后重试')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function onDelete(id: number, name: string) {
    if (!confirm(`确定删除文件「${name}」？`)) return
    const res = await fetch(`/api/files/${id}`, { method: 'DELETE' })
    if (!res.ok) {
      alert('删除失败：' + (await res.text().catch(() => '')))
      return
    }
    await load()
  }

  function onExport(id: number, name: string) {
    const a = document.createElement('a')
    a.href = `/api/export/${id}`
    a.download = name.replace(/\.(xlsx|xls)$/i, '') + '_导出.xlsx'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  const visibleFiles = ownerFilter === 'all' ? files : files.filter(file => String(file.ownerId) === ownerFilter)

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="w-full">
          <h1 className="text-2xl font-bold text-slate-900">文件</h1>
          <p className="text-sm text-slate-500 mt-0.5">{isAdmin ? '查看并管理所有用户上传的数据' : '管理你上传的表格文件'}</p>
        </div>
        {isAdmin && (
          <select value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-700">
            <option value="all">全部用户（{owners.length}）</option>
            {owners.map(owner => <option key={owner.id} value={owner.id}>{owner.username}</option>)}
          </select>
        )}
        <input ref={inputRef} type="file" accept=".xlsx,.xls,.zip" className="hidden" onChange={onUpload} />
        <button
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium shadow-sm"
        >
          {uploading ? '上传中…' : '上传文件'}
        </button>
        <button onClick={load} className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm text-slate-700">
          刷新
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={load} className="font-medium text-red-700 underline">重新加载</button>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">加载中…</div>
      ) : visibleFiles.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
          {error ? '暂时无法确认文件列表，请重新加载' : ownerFilter === 'all' ? '暂无文件' : '该用户暂无上传文件'}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleFiles.map(f => (
            <div key={f.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 hover:shadow-md hover:border-blue-200 transition">
              <a href={`/files/${f.id}`} target="_blank" rel="noopener noreferrer" className="block group">
                <div className="font-semibold text-slate-900 truncate group-hover:text-blue-700" title={f.fileName}>{f.fileName}</div>
                <div className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
                  <span>{isAdmin ? `上传人：${f.ownerName || `用户 ${f.ownerId}`}` : '我的文件'}</span>
                  <span className="shrink-0">{f.parseStatus || (f.parsed ? 'done' : 'pending')}</span>
                </div>
                {f.createdAt && <div className="text-xs text-slate-400 mt-1">{new Date(f.createdAt).toLocaleString('zh-CN', { hour12: false })}</div>}
              </a>
              <div className="mt-4 flex gap-2">
                <a href={`/files/${f.id}`} target="_blank" rel="noopener noreferrer" className="flex-1 text-center px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white">
                  打开数据
                </a>
                <button onClick={() => onExport(f.id, f.fileName)} className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700">
                  下载
                </button>
                {f.canDelete && (
                  <button onClick={() => onDelete(f.id, f.fileName)} className="flex-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-medium text-red-600">
                    删除
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}