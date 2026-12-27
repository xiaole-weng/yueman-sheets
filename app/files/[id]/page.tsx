'use client'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { SheetTable } from '@/components/SheetTable'
import HideSidebar from './HideSidebar'

export default function FileDetailPage() {
  const params = useParams()
  const id = Number(params.id)
  const [file, setFile] = useState<any>(null)
  const [sheetId, setSheetId] = useState<number | null>(null)
  const [pages, setPages] = useState<any[]>([])
  const [activePage, setActivePage] = useState<number | null>(null)
  const [meName, setMeName] = useState('')
  const initialized = useRef(false)

  async function loadFile() {
    const res = await fetch(`/api/files/${id}`)
    if (res.ok) {
      const data = await res.json()
      setFile(data.file)
      if (!initialized.current && data.file.sheets?.[0]) {
        setSheetId(data.file.sheets[0].id)
        initialized.current = true
      }
      if (data.file.parseStatus !== 'done') {
        fetch(`/api/files/${id}/parse`, { method: 'POST' }).catch(() => {})
      }
    }
  }

  async function loadPages() {
    const res = await fetch('/api/pages')
    if (res.ok) {
      const d: any = await res.json().catch(() => ({}))
      setPages(Array.isArray(d?.pages) ? d.pages : [])
    }
  }

  useEffect(() => {
    loadFile()
    loadPages()
    const timer = setInterval(() => {
      if (!file || file.parseStatus === 'parsing' || file.parseStatus === 'pending' || file.parseStatus === 'error') loadFile()
    }, 2000)
    return () => clearInterval(timer)
  }, [id, file?.parseStatus])

  useEffect(() => {
    fetch('/api/auth/me')
      .then(r => r.ok ? r.json() : { user: null })
      .then((d: any) => {
        if (d?.user?.username) setMeName(d.user.username)
      })
      .catch(() => {})
  }, [])

  async function addPage() {
    const name = prompt('页面名称')
    if (!name) return
    const res = await fetch('/api/pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    if (res.ok) {
      const d: any = await res.json().catch(() => ({}))
      if (d?.page?.sheetId) {
        setPages(ps => [...ps, d.page])
        setActivePage(d.page.id)
      } else {
        await loadPages()
        if (d?.page?.id) setActivePage(d.page.id)
      }
    } else {
      alert('新增页面失败：' + (await res.text().catch(() => '')))
    }
  }

  async function deletePage(pageId: number, pageName: string) {
    if (!confirm(`确定删除页面「${pageName}」？`)) return
    const res = await fetch(`/api/pages/${pageId}`, { method: 'DELETE' })
    if (res.ok) {
      setPages(ps => ps.filter(p => p.id !== pageId))
      if (activePage === pageId) setActivePage(null)
    } else {
      alert('删除失败')
    }
  }

  if (!file) return <div className="p-6">加载中…</div>
  const sheet = file.sheets?.find((s: any) => s.id === sheetId)
  const page = pages.find(p => p.id === activePage)

  const defaultPageColumns = Array.from({ length: 10 }).map((_, i) => ({
    key: `col${i}`,
    label: String.fromCharCode(65 + i),
    width: 140,
  }))

  return (
    <div className="p-4 space-y-3">
      <HideSidebar username={meName} />

      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">{file.fileName}</h1>
        <a href={`/api/export/${id}`} className="border rounded px-3 py-1.5 text-sm bg-white">导出 Excel</a>
      </div>

      {file.parseStatus === 'parsing' && <div className="text-sm text-blue-600">正在解析…</div>}
      {file.parseStatus === 'done' && <div className="text-sm text-green-600">解析完成</div>}
      {file.parseStatus === 'error' && <div className="text-sm text-red-600">解析失败：{file.parseError}</div>}
      {file.parseStatus === 'pending' && <div className="text-sm text-slate-500">等待解析…</div>}

      <div className="flex gap-1 flex-wrap items-center">
        {(file.sheets || []).map((s: any) => (
          <button
            key={s.id}
            onClick={() => { setSheetId(s.id); setActivePage(null) }}
            className={`px-3 py-1 rounded text-sm border ${s.id === sheetId ? 'bg-blue-600 text-white' : 'bg-white'}`}
          >
            {s.name}
          </button>
        ))}
        {pages.map(p => (
          <span key={p.id} className="inline-flex items-center">
            <button
              onClick={() => { setActivePage(p.id); setSheetId(null) }}
              className={`px-3 py-1 rounded-l text-sm border ${p.id === activePage ? 'bg-green-600 text-white' : 'bg-white'}`}
            >
              {p.name}
            </button>
            <button
              onClick={() => deletePage(p.id, p.name)}
              title="删除页面"
              className={`px-2 py-1 rounded-r text-sm border border-l-0 ${
                p.id === activePage ? 'bg-green-600 text-white' : 'bg-white text-red-600'
              } hover:bg-red-50`}
            >
              ×
            </button>
          </span>
        ))}
        <button onClick={addPage} className="px-3 py-1 rounded text-sm border bg-white">+ 新增页面</button>
      </div>

      {sheet && (
        <SheetTable
          key={sheet.id}
          sheetId={sheet.id}
          columns={sheet.columns || []}
          conditions={sheet.conditions || []}
          readOnly={false}
        />
      )}

      {page && page.sheetId && (
        <div className="space-y-2">
          <div className="text-sm text-gray-500">页面：{page.name}</div>
          <SheetTable
            key={`page-${page.id}`}
            sheetId={page.sheetId}
            pageId={page.id}
            mode="page"
            columns={(page.columns as any) || defaultPageColumns}
            conditions={page.conditions || []}
            readOnly={false}
          />
        </div>
      )}
    </div>
  )
}