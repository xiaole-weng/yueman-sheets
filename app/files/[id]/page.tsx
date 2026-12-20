'use client'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { SheetTable } from '@/components/SheetTable'

export default function FileDetailPage() {
  const params = useParams()
  const id = Number(params.id)
  const [file, setFile] = useState<any>(null)
  const [sheetId, setSheetId] = useState<number | null>(null)
  const initialized = useRef(false)

  async function load() {
    const res = await fetch(`/api/files/${id}`)
    if (res.ok) {
      const data = await res.json()
      setFile(data.file)
      if (!initialized.current && data.file.sheets[0]) {
        setSheetId(data.file.sheets[0].id)
        initialized.current = true
      }
    }
  }

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      if (!file || file.parseStatus === 'parsing') load()
    }, 2000)
    return () => clearInterval(timer)
  }, [id, file?.parseStatus])

  if (!file) return <div className="p-6">加载中…</div>

  const sheet = file.sheets.find((s: any) => s.id === sheetId)

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">{file.fileName}</h1>
        <a href={`/api/export/${id}`} className="border rounded px-3 py-1.5 text-sm bg-white">导出 Excel</a>
      </div>

      {file.parseStatus === 'parsing' && <div className="text-sm text-blue-600">正在解析…</div>}
      {file.parseStatus === 'done' && <div className="text-sm text-green-600">解析完成</div>}
      {file.parseStatus === 'error' && <div className="text-sm text-red-600">解析失败：{file.parseError}</div>}

      <div className="flex gap-1 flex-wrap">
        {file.sheets.map((s: any) => (
          <button
            key={s.id}
            onClick={() => setSheetId(s.id)}
            className={`px-3 py-1 rounded text-sm border ${s.id === sheetId ? 'bg-blue-600 text-white' : 'bg-white'}`}
          >
            {s.name}
          </button>
        ))}
      </div>

      {sheet && (
        <SheetTable
          key={sheet.id}
          sheetId={sheet.id}
          columns={sheet.columns}
          conditions={sheet.conditions || []}
          readOnly={false}
        />
      )}
    </div>
  )
}