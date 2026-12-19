'use client'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { SheetTable } from '@/components/SheetTable'

export default function FileDetailPage() {
  const params = useParams()
  const id = Number(params.id)
  const [file, setFile] = useState<any>(null)
  const [sheetId, setSheetId] = useState<number | null>(null)
  const [rows, setRows] = useState<any[]>([])

  useEffect(() => {
    (async () => {
      const res = await fetch(`/api/files/${id}`)
      if (res.ok) {
        const data = await res.json()
        setFile(data.file)
        if (data.file.sheets[0]) setSheetId(data.file.sheets[0].id)
      }
    })()
  }, [id])

  useEffect(() => {
    if (!sheetId) return
    fetch(`/api/rows?sheetId=${sheetId}`).then(r => r.json()).then(d => setRows(d.rows ?? []))
  }, [sheetId])

  if (!file) return <div className="p-6">加载中…</div>
  const sheet = file.sheets.find((s: any) => s.id === sheetId)

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">{file.fileName}</h1>
        <a href={`/api/export/${id}`} className="border rounded px-3 py-1.5 text-sm bg-white">导出 Excel</a>
      </div>
      <div className="flex gap-1 flex-wrap">
        {file.sheets.map((s: any) => (
          <button key={s.id} onClick={() => setSheetId(s.id)}
            className={`px-3 py-1 rounded text-sm border ${s.id === sheetId ? 'bg-blue-600 text-white' : 'bg-white'}`}>
            {s.name}
          </button>
        ))}
      </div>
      {sheet && (
        <SheetTable
          sheetId={sheet.id}
          columns={sheet.columns}
          conditions={sheet.conditions || []}
          initialRows={rows}
          readOnly={false}
        />
      )}
    </div>
  )
}