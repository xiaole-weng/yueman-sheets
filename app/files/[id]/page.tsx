'use client'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { SheetTable } from '@/components/SheetTable'

export default function FileDetailPage() {
  const params = useParams()
  const id = Number(params.id)
  const [file, setFile] = useState<any>(null)
  const [sheetId, setSheetId] = useState<number | null>(null)
  const [pages, setPages] = useState<any[]>([])
  const [activePage, setActivePage] = useState<number | null>(null)
  const [meName, setMeName] = useState('')
  const [meRole, setMeRole] = useState('')
  const [meId, setMeId] = useState<number | null>(null)
  const initialized = useRef(false)

  async function loadFile() {
    const res = await fetch(`/api/files/${id}`)
    if (!res.ok) return
    const data = await res.json().catch(() => ({}))
    const f = data?.file
    if (!f) return
    setFile(f)
    const sheets = Array.isArray(f.sheets) ? f.sheets : []
    if (!initialized.current && sheets[0]) {
      setSheetId(sheets[0].id)
      initialized.current = true
    }
    if (f.parseStatus !== 'done') {
      fetch(`/api/files/${id}/parse`, { method: 'POST' }).catch(() => {})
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
      if (!file || file.parseStatus !== 'done') loadFile()
    }, 1500)
    return () => clearInterval(timer)
  }, [id, file?.parseStatus])

  useEffect(() => {
    fetch('/api/auth/me')
      .then(r => r.ok ? r.json() : { user: null })
      .then((d: any) => {
        const u = d?.user
        if (u?.username) setMeName(u.username)
        if (u?.role) setMeRole(u.role)
        if (u?.id) setMeId(Number(u.id))
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const aside = document.getElementById('app-sidebar')
    const main = document.getElementById('app-main')
    const parent = main?.parentElement
    if (aside) aside.style.display = 'none'
    if (parent) parent.style.display = 'block'
    if (main) {
      main.style.width = '100%'
      main.style.padding = '0'
    }
    return () => {
      if (aside) aside.style.display = ''
      if (parent) parent.style.display = ''
      if (main) {
        main.style.width = ''
        main.style.padding = ''
      }
    }
  }, [])

  async function addPage() {
    const name = prompt('页面名称')
    if (!name) return
    const res = await fetch('/api/pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, fileId: id }),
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
  const sheets = Array.isArray(file.sheets) ? file.sheets : []
  // 页面（新增页面）对应的底层工作表就在这个文件里，标签栏里只按“页面”显示一次，
  // 不能再把它的工作表也当成普通工作表列出来（否则同一个页会出现两个标签）
  const pageSheetIds = new Set(pages.map((p: any) => p.sheetId).filter(Boolean))
  const tabSheets = sheets.filter((s: any) => !pageSheetIds.has(s.id))
  const sheet = sheets.find((s: any) => s.id === sheetId)
  const page = pages.find(p => p.id === activePage)
  // 只有文件所有者本人可以编辑；管理员/超级管理员只能查看、筛选，不能改用户数据
  const canEditFile = meId !== null && file.ownerId === meId

  const parseColumns = (cols: any) => {
    if (Array.isArray(cols)) return cols
    if (typeof cols === 'string') {
      try { const arr = JSON.parse(cols); return Array.isArray(arr) ? arr : [] } catch { return [] }
    }
    return []
  }

  const defaultPageColumns = Array.from({ length: 10 }).map((_, i) => ({
    key: `col${i}`,
    label: String.fromCharCode(65 + i),
    width: 140,
  }))

  const tabsBar = (
    <div className="flex gap-1.5 flex-wrap items-center rounded-xl border border-slate-200 bg-slate-50 p-2 text-[14px]">
      {tabSheets.map((s: any) => (
        <button
          key={s.id}
          onClick={() => { setSheetId(s.id); setActivePage(null) }}
          className={`px-3 py-1.5 rounded-lg text-[14px] border ${s.id === sheetId ? 'bg-blue-600 text-white border-blue-600' : 'bg-white border-slate-300'}`}
        >
          {s.name}
        </button>
      ))}
      {pages.map(p => (
        <span key={p.id} className="inline-flex items-center">
          <button
            onClick={() => { setActivePage(p.id); setSheetId(null) }}
            className={`px-3 py-1.5 rounded-l-lg text-[14px] border ${p.id === activePage ? 'bg-green-600 text-white border-green-600' : 'bg-white border-slate-300'}`}
          >
            {p.name}
          </button>
          <button
            onClick={() => deletePage(p.id, p.name)}
            title="删除页面"
            className={`px-2 py-1.5 rounded-r-lg text-[14px] border border-l-0 ${
              p.id === activePage ? 'bg-green-600 text-white border-green-600' : 'bg-white border-slate-300 text-red-600'
            } hover:bg-red-50`}
          >
            ×
          </button>
        </span>
      ))}
      <button onClick={addPage} className="px-3 py-1.5 rounded-lg text-[14px] border border-slate-300 bg-white">+ 新增页面</button>
      <button
        type="button"
        onClick={() => {
          // 带上表格当前的筛选/排序条件，导出结果和网页看到的一致
          let qs = ''
          try {
            const sheetId = file.sheets?.[0]?.id
            qs = (sheetId && sessionStorage.getItem(`sheet_export_qs_${sheetId}`)) || ''
          } catch {}
          window.location.href = `/api/export/${id}${qs ? `?${qs}` : ''}`
        }}
        className="ml-auto rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-1.5 text-[14px] font-medium text-blue-700 transition hover:border-blue-400 hover:bg-blue-100"
      >导出 Excel</button>
    </div>
  )

  // 当前登录用户信息：作为顶部那一行的一部分，与“正在查看”并排放置
  const userBadge = (
    <span className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-slate-900 via-blue-900 to-blue-700 px-4 py-1.5 text-white shadow-sm">
      <span className="text-[14px] font-semibold tracking-wide">{meName || '用户'}</span>
      <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[13px] text-blue-50">
        {meRole === 'super_admin' ? '超级管理员' : meRole === 'admin' ? '管理员' : '普通用户'}
      </span>
    </span>
  )

  return (
    <div className="p-4 space-y-3 text-[14px]">
      {file.parseStatus === 'parsing' && <div className="text-sm text-blue-600">正在解析…</div>}
      {file.parseStatus === 'error' && <div className="text-sm text-red-600">解析失败：{file.parseError}</div>}
      {file.parseStatus === 'pending' && <div className="text-sm text-slate-500">等待解析…</div>}
      {!canEditFile && meId !== null && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          当前为只读模式：管理员可以查看其他用户的数据，但不能修改；自己的文件可正常编辑。
        </div>
      )}

      {sheet && (
        <SheetTable
          key={sheet.id}
          sheetId={sheet.id}
          columns={parseColumns(sheet.columns)}
          conditions={sheet.conditions || []}
          readOnly={!canEditFile}
          tabsSlot={tabsBar}
          userSlot={userBadge}
        />
      )}

      {!sheet && file.parseStatus === 'done' && sheets.length === 0 && (
        <div className="text-sm text-slate-500">该文件没有解析出工作表</div>
      )}

      {page && page.sheetId && (
        <div className="space-y-2">
          <div className="text-sm text-gray-500">页面：{page.name}</div>
          <SheetTable
            key={`page-${page.id}`}
            sheetId={page.sheetId}
            pageId={page.id}
            mode="page"
            columns={parseColumns(page.columns) || defaultPageColumns}
            conditions={page.conditions || []}
            readOnly={!canEditFile}
            tabsSlot={tabsBar}
            userSlot={userBadge}
          />
        </div>
      )}
    </div>
  )
}