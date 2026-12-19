'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'

export default function FilesPage() {
  const [files, setFiles] = useState<any[]>([])
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(false)

  async function load() {
    const res = await fetch('/api/files')
    if (res.ok) setFiles((await res.json()).files)
  }
  useEffect(() => { load() }, [])

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setLoading(true); setMsg('')
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/files', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok) return alert(data.error || '上传失败')

      if (data.fileId && (file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls'))) {
        setMsg('上传成功，正在解析…')
        const pRes = await fetch(`/api/files/${data.fileId}/parse`, { method: 'POST' })
        const pData = await pRes.json()
        if (!pRes.ok) alert(pData.error || '解析失败')
        else setMsg('解析完成')
      } else {
        setMsg('上传成功')
      }
      await load()
    } catch (err: any) {
      alert('上传失败：' + (err?.message || '网络错误'))
    } finally {
      setLoading(false)
      e.target.value = ''
    }
  }

  async function del(id: number) {
    if (!confirm('确认删除？')) return
    await fetch(`/api/files/${id}`, { method: 'DELETE' })
    load()
  }

  return (
    <div className="p-6 space-y-4 max-w-4xl">
      <h1 className="text-xl font-bold">我的文件</h1>
      <input type="file" accept=".xlsx,.xls" onChange={upload} disabled={loading} />
      {msg && <div className="border rounded p-2 bg-green-50 text-green-800 text-sm">{msg}</div>}
      <ul className="space-y-2">
        {files.map(f => (
          <li key={f.id} className="border rounded p-3 bg-white flex items-center justify-between">
            <Link href={`/files/${f.id}`} className="text-blue-600 font-medium">{f.fileName}</Link>
            <div className="flex gap-2">
              <a href={`/api/export/${f.id}`} className="text-blue-600 text-sm">导出</a>
              <button onClick={() => del(f.id)} className="text-red-500 text-sm">删除</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}