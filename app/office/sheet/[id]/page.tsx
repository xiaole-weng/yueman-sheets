'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { SheetTable } from '@/components/SheetTable'

type Col = { key: string; label: string; width?: number }

export default function OfficeSheetPage() {
  const params = useParams()
  const id = Number(params.id)

  const [doc, setDoc] = useState<any>(null)
  const [columns, setColumns] = useState<Col[]>([])
  const [title, setTitle] = useState('')
  const [status, setStatus] = useState('')
  const [needLogin, setNeedLogin] = useState(false)
  const timerRef = useRef<any>(null)
  const titleRef = useRef('')

  useEffect(() => {
    fetch(`/api/office/docs/${id}`)
      .then(async r => {
        if (r.status === 401) { setNeedLogin(true); return null }
        if (!r.ok) throw new Error(await r.text().catch(() => '加载失败'))
        return r.json()
      })
      .then((data: any) => {
        if (!data?.doc) return
        setDoc(data.doc)
        setTitle(data.doc.title)
        titleRef.current = data.doc.title
        setColumns(Array.isArray(data.columns) ? data.columns : [])
      })
      .catch(e => setStatus(String(e?.message || e)))
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [id])

  function onTitle(v: string) {
    setTitle(v)
    titleRef.current = v
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      setStatus('保存中…')
      const res = await fetch(`/api/office/docs/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: titleRef.current }),
      }).catch(() => null)
      setStatus(res && res.ok ? '已保存' : '保存失败')
    }, 700)
  }

  if (needLogin) {
    return (
      <div className="max-w-xl mx-auto mt-16 bg-white rounded-2xl border border-slate-200 p-10 text-center">
        <div className="text-lg font-semibold text-slate-800">请先登录</div>
        <Link href="/login" className="inline-block mt-4 px-4 py-2 rounded-lg bg-blue-600 text-white">去登录</Link>
      </div>
    )
  }

  if (!doc) return <div className="p-8 text-slate-500">{status || '加载中…'}</div>
  if (!doc.sheetId) return <div className="p-8 text-slate-500">表格初始化失败，请返回工作台重新创建</div>

  return (
    <div className="min-h-screen bg-slate-100 -m-4 flex flex-col">
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-3">
        <Link href="/office" className="text-slate-500 hover:text-blue-600 text-sm">← 工作台</Link>
        <span className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">S</span>
        <input
          value={title}
          onChange={e => onTitle(e.target.value)}
          className="flex-1 min-w-0 text-lg font-semibold text-slate-800 outline-none border-b border-transparent focus:border-emerald-400 pb-0.5"
        />
        <span className="text-xs text-slate-400 shrink-0">{status || '编辑自动保存'}</span>
        <a href={`/api/office/docs/${id}/export`} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm">导出 CSV</a>
      </div>

      <div className="flex-1 min-h-0 p-2">
        <SheetTable
          sheetId={doc.sheetId}
          columns={columns}
          conditions={[]}
          readOnly={false}
        />
      </div>
    </div>
  )
}
