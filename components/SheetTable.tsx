'use client'
import { useEffect, useMemo, useRef, useState } from 'react'

type Col = { key: string; label: string; width?: number }
type Row = { id: number; rowIndex: number; data: Record<string, any>; version: number; _blank?: boolean }
type UndoItem = { rowId: number; prevData: Record<string, any>; nextData: Record<string, any> }
type FilterState = {
  query: string
  filters: Record<string, Set<string>>
  colorFilter: 'none' | 'green' | 'red' | null
  scrollTop: number
}

const ROW_H = 34
const BLANK_COUNT = 20
const COLOR_PALETTE = [
  '#C00000','#FF0000','#FFC000','#FFFF00','#92D050',
  '#00B050','#00B0F0','#0070C0','#002060','#7030A0','#000000',
]

const rowsCache = new Map<number, Row[]>()
const filterCache = new Map<number, FilterState>()
const undoCache = new Map<number, UndoItem[]>()
const redoCache = new Map<number, UndoItem[]>()
const colsCache = new Map<number, Col[]>()

function normalizeCols(input: any[]): Col[] {
  return (input || []).map((c: any) => ({
    key: c.key,
    label: c.label ?? c.title ?? c.key,
    width: c.width,
  }))
}

function saveColsCache(sheetId: number, cols: Col[]) {
  colsCache.set(sheetId, cols)
  try {
    const obj: any = {}
    colsCache.forEach((v, k) => { obj[k] = v })
    sessionStorage.setItem('sheet_cols_cache', JSON.stringify(obj))
  } catch {}
}

function loadColsCache(sheetId: number): Col[] | undefined {
  if (colsCache.has(sheetId)) return colsCache.get(sheetId)
  try {
    const raw = sessionStorage.getItem('sheet_cols_cache')
    if (!raw) return undefined
    const obj = JSON.parse(raw)
    const item = obj?.[String(sheetId)]
    if (!item) return undefined
    const list = normalizeCols(item)
    colsCache.set(sheetId, list)
    return list
  } catch {
    return undefined
  }
}

function parseDate(v: string) {
  const m = String(v ?? '').match(/^(\d{4})[\/\-年](\d{1,2})(?:[\/\-月](\d{1,2}))?/)
  if (!m) return null
  return { y: Number(m[1]), mo: Number(m[2]), d: m[3] ? Number(m[3]) : null }
}

function parseClipboardText(text: string): string[][] {
  const rows = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  while (rows.length && rows[0].trim() === '') rows.shift()
  while (rows.length && rows[rows.length - 1].trim() === '') rows.pop()
  return rows.map(r => r.split('\t'))
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

function saveFilterCache(sheetId: number, state: FilterState) {
  filterCache.set(sheetId, state)
  try {
    const obj: any = {}
    filterCache.forEach((v, k) => {
      obj[k] = {
        query: v.query,
        filters: Object.fromEntries(Object.entries(v.filters).map(([ck, set]) => [ck, Array.from(set)])),
        colorFilter: v.colorFilter,
        scrollTop: v.scrollTop,
      }
    })
    sessionStorage.setItem('sheet_filter_cache', JSON.stringify(obj))
  } catch {}
}

function loadFilterCacheFromSession(sheetId: number): FilterState | undefined {
  if (filterCache.has(sheetId)) return filterCache.get(sheetId)
  try {
    const raw = sessionStorage.getItem('sheet_filter_cache')
    if (!raw) return undefined
    const obj = JSON.parse(raw)
    const item = obj?.[String(sheetId)]
    if (!item) return undefined
    const filters: Record<string, Set<string>> = {}
    Object.entries(item.filters || {}).forEach(([k, arr]: any) => {
      filters[k] = new Set(arr || [])
    })
    const state: FilterState = {
      query: item.query || '',
      filters,
      colorFilter: item.colorFilter ?? null,
      scrollTop: Number(item.scrollTop) || 0,
    }
    filterCache.set(sheetId, state)
    return state
  } catch {
    return undefined
  }
}

export function SheetTable({
  sheetId, columns, conditions, readOnly, mode = 'sheet', pageId,
}: {
  sheetId: number
  columns: Col[]
  conditions: any[]
  readOnly: boolean
  mode?: 'sheet' | 'page'
  pageId?: number
}) {
  const isPage = mode === 'page'
  const initialFilter = loadFilterCacheFromSession(sheetId)
  const [cols, setCols] = useState<Col[]>(() => loadColsCache(sheetId) || normalizeCols(columns))
  const [rows, setRows] = useState<Row[]>(() => rowsCache.get(sheetId) || [])
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState(initialFilter?.query || '')
  const [showYear, setShowYear] = useState(false)
  const [filters, setFilters] = useState<Record<string, Set<string>>>(initialFilter?.filters || {})
  const [colorFilter, setColorFilter] = useState<'none' | 'green' | 'red' | null>(initialFilter?.colorFilter || null)
  const [openCol, setOpenCol] = useState<string | null>(null)
  const [tab, setTab] = useState<'values' | 'color' | 'cond'>('values')
  const [searchFilter, setSearchFilter] = useState('')
  const [scrollTop, setScrollTop] = useState(initialFilter?.scrollTop || 0)
  const [viewH, setViewH] = useState(600)
  const [selectedRow, setSelectedRow] = useState<number | null>(null)
  const [selectedCol, setSelectedCol] = useState<string | null>(null)
  const [editingCol, setEditingCol] = useState<string | null>(null)
  const [flashRow, setFlashRow] = useState<number | null>(null)
  const [summary, setSummary] = useState<{ label: string; sum: number | null; avg: number | null; count: number } | null>(null)
  const [allSelected, setAllSelected] = useState(false)
  const [history, setHistory] = useState<any[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const boxRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const undoStackRef = useRef<UndoItem[]>(undoCache.get(sheetId) || [])
  const redoStackRef = useRef<UndoItem[]>(redoCache.get(sheetId) || [])
  const copiedRowRef = useRef<Record<string, any> | null>(null)
  const restoringScrollRef = useRef(false)

  const colsApi = isPage && pageId ? `/api/pages/${pageId}` : `/api/sheets/${sheetId}`
  const columnsApi = `/api/sheets/${sheetId}/columns`

  // 后端 columns 更新时，如果本地没有缓存才覆盖，避免切回时丢手动列宽
  useEffect(() => {
    const cached = loadColsCache(sheetId)
    if (!cached) setCols(normalizeCols(columns))
  }, [columns, sheetId])

  useEffect(() => {
    const f = loadFilterCacheFromSession(sheetId)
    setQuery(f?.query || '')
    setFilters(f?.filters || {})
    setColorFilter(f?.colorFilter || null)
    setScrollTop(f?.scrollTop || 0)
    undoStackRef.current = undoCache.get(sheetId) || []
    redoStackRef.current = redoCache.get(sheetId) || []
    setSelectedRow(null)
    setSelectedCol(null)
    setAllSelected(false)
  }, [sheetId])

  useEffect(() => {
    saveFilterCache(sheetId, { query, filters, colorFilter, scrollTop })
  }, [sheetId, query, filters, colorFilter, scrollTop])

  useEffect(() => {
    if (!boxRef.current) return
    const target = loadFilterCacheFromSession(sheetId)?.scrollTop || 0
    restoringScrollRef.current = true
    boxRef.current.scrollTop = target
    requestAnimationFrame(() => {
      restoringScrollRef.current = false
    })
  }, [sheetId, rows.length])

  async function loadAll() {
    const cached = rowsCache.get(sheetId)
    if (cached) setRows(cached)
    setLoading(true)
    const res = await fetch(`/api/rows?sheetId=${sheetId}&offset=0&limit=100000`)
    if (res.ok) {
      const data = await res.json()
      const list = data.rows || []
      setRows(list)
      rowsCache.set(sheetId, list)
    }
    setLoading(false)
  }

  useEffect(() => {
    setRows(rowsCache.get(sheetId) || [])
    loadAll()
  }, [sheetId])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    setViewH(el.clientHeight)
    const onResize = () => setViewH(el.clientHeight)
    window.addEventListener('resize', onResize)
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('.sheet-filter-panel')) setOpenCol(null)
      if (!t.closest('th') && !t.closest('.toolbar')) setSelectedCol(null)
      const isHashTh = t.closest('th')?.firstElementChild?.textContent?.trim() === '#'
      if (!isHashTh && allSelected) setAllSelected(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('mousedown', onClick)
    }
  }, [allSelected])

  function updateRows(next: Row[]) {
    setRows(next)
    rowsCache.set(sheetId, next)
  }

  function pushUndo(item: UndoItem) {
    undoStackRef.current.push(item)
    if (undoStackRef.current.length > 100) undoStackRef.current.shift()
    redoStackRef.current = []
    undoCache.set(sheetId, undoStackRef.current)
    redoCache.set(sheetId, redoStackRef.current)
  }

  function saveCell(row: Row, key: string, value: any, recordUndo = true) {
    if (readOnly) return
    const prevData = { ...row.data }
    const next = { ...row, data: { ...row.data, [key]: value } }
    updateRows(rows.map(r => r.id === row.id ? next : r))
    if (recordUndo) {
      pushUndo({ rowId: row.id, prevData, nextData: { ...next.data } })
    }
    if (row._blank) return
    fetch(`/api/rows/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: next.data, version: row.version }),
    }).then(r => r.json()).then(d => {
      if (d.row) updateRows(rows.map(r => r.id === d.row.id ? d.row : r))
    })
  }

  function undo() {
    const item = undoStackRef.current.pop()
    if (!item) return alert('没有可撤销的操作')
    const row = rows.find(r => r.id === item.rowId)
    if (!row) return alert('该行已不存在')
    redoStackRef.current.push(item)
    undoCache.set(sheetId, undoStackRef.current)
    redoCache.set(sheetId, redoStackRef.current)
    const next = { ...row, data: item.prevData }
    updateRows(rows.map(r => r.id === row.id ? next : r))
    if (row._blank) return
    fetch(`/api/rows/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: item.prevData, version: row.version }),
    }).then(r => r.json()).then(d => {
      if (d.row) updateRows(rows.map(r => r.id === d.row.id ? d.row : r))
    })
  }

  function redo() {
    const item = redoStackRef.current.pop()
    if (!item) return alert('没有可恢复的操作')
    const row = rows.find(r => r.id === item.rowId)
    if (!row) return alert('该行已不存在')
    undoStackRef.current.push(item)
    undoCache.set(sheetId, undoStackRef.current)
    redoCache.set(sheetId, redoStackRef.current)
    const next = { ...row, data: item.nextData }
    updateRows(rows.map(r => r.id === row.id ? next : r))
    if (row._blank) return
    fetch(`/api/rows/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: item.nextData, version: row.version }),
    }).then(r => r.json()).then(d => {
      if (d.row) updateRows(rows.map(r => r.id === d.row.id ? d.row : r))
    })
  }

  function statusOf(row: Row) {
    return String(row.data['col_status'] ?? '')
  }

  function rowStyle(row: Row): React.CSSProperties {
    const s = statusOf(row)
    const styles = (row.data.__styles || {}) as Record<string, any>
    const base: React.CSSProperties = {}
    if (s === '✅') base.backgroundColor = '#c6efce'
    if (s === '❌') {
      base.color = '#dc2626'
      base.fontWeight = 700
    }
    if (s === '🟢') base.color = '#1d4ed8'
    const first = Object.values(styles)[0] as any
    if (first?.bg) base.backgroundColor = first.bg
    if (first?.font) base.color = first.font
    if (flashRow === row.id) base.backgroundColor = '#fde68a'
    if (selectedRow === row.id || allSelected) base.backgroundColor = '#e0f2fe'
    return base
  }

  function displayValue(key: string, v: any) {
    if (!showYear && typeof v === 'string' && /^\d{4}\/\d{2}\/\d{2}/.test(v)) return v.slice(5)
    return v ?? ''
  }

  const columnValues = useMemo(() => {
    const map: Record<string, string[]> = {}
    cols.forEach(c => {
      const set = new Set<string>()
      rows.forEach(r => set.add(String(r.data[c.key] ?? '')))
      map[c.key] = Array.from(set).sort()
    })
    return map
  }, [rows, cols])

  const displayed = useMemo(() => rows.filter(r => {
    if (query && !cols.some(c => String(r.data[c.key] ?? '').includes(query))) return false
    for (const [k, set] of Object.entries(filters)) {
      if (set.size > 0 && !set.has(String(r.data[k] ?? ''))) return false
    }
    if (colorFilter === 'none' && statusOf(r) !== '') return false
    if (colorFilter === 'green' && statusOf(r) !== '✅') return false
    if (colorFilter === 'red' && statusOf(r) !== '❌') return false
    return true
  }), [rows, query, filters, colorFilter, cols])

  const blankRows: Row[] = useMemo(() => {
    return Array.from({ length: BLANK_COUNT }).map((_, i) => ({
      id: -(i + 1),
      rowIndex: displayed.length + i + 1,
      data: Object.fromEntries(cols.map(c => [c.key, ''])),
      version: 0,
      _blank: true,
    }))
  }, [displayed.length, cols])

  const allRows = [...displayed, ...blankRows]
  const totalH = allRows.length * ROW_H
  const start = Math.max(0, Math.floor(scrollTop / ROW_H) - 8)
  const end = Math.min(allRows.length - 1, Math.ceil((scrollTop + viewH) / ROW_H) + 8)
  const visible = allRows.slice(start, end + 1)

  function flash(id: number) {
    setFlashRow(id)
    setTimeout(() => setFlashRow(null), 1200)
  }

  function calcSummary(c: Col) {
    const raw = displayed.map(r => r.data[c.key])
    const nums = raw.map(v => Number(v)).filter(n => !Number.isNaN(n) && String(n).trim() !== '')
    const count = raw.filter(v => String(v ?? '').trim() !== '').length
    const sum = nums.length ? nums.reduce((a, b) => a + b, 0) : null
    const avg = nums.length ? sum! / nums.length : null
    setSummary({ label: c.label, sum, avg, count })
  }

  async function clearAllRows() {
    if (readOnly) return
    if (!confirm('清除所有数据行内容？表头保留')) return
    await fetch('/api/rows/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sheetId }),
    })
    rowsCache.delete(sheetId)
    setAllSelected(false)
    await loadAll()
  }

  async function persistCols(nextCols: Col[]) {
    saveColsCache(sheetId, nextCols)
    try {
      await fetch(colsApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ columns: nextCols }),
      })
    } catch {}
  }

  async function addColumn() {
    if (readOnly) return
    if (!selectedCol) return alert('请先点击表头选中一列')
    const countStr = prompt('插入列数量', '1')
    if (!countStr) return
    const count = Math.max(1, Math.min(100, Number(countStr) || 1))
    const idx = cols.findIndex(c => c.key === selectedCol) + 1
    let currentCols = cols
    for (let i = 0; i < count; i++) {
      const label = prompt(`第 ${i + 1} 列列名`, `新列${i + 1}`)
      if (!label) break
      const res = await fetch(columnsApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label, index: idx + i }),
      })
      if (res.ok) {
        const d = await res.json()
        currentCols = normalizeCols(d.columns)
        setCols(currentCols)
      }
    }
    if (isPage && pageId) {
      await persistCols(currentCols)
    } else {
      saveColsCache(sheetId, currentCols)
    }
  }

  async function deleteColumn() {
    if (readOnly || !selectedCol) return
    if (!confirm('删除选中列？')) return
    const res = await fetch(`${columnsApi}?key=${encodeURIComponent(selectedCol)}`, { method: 'DELETE' })
    if (res.ok) {
      const d = await res.json()
      const nextCols = normalizeCols(d.columns)
      setCols(nextCols)
      setSelectedCol(null)
      if (isPage && pageId) {
        await persistCols(nextCols)
      } else {
        saveColsCache(sheetId, nextCols)
      }
    } else {
      alert('删除列失败')
    }
  }

  async function addRow() {
    if (readOnly) return
    const nStr = prompt('新增行数', '1')
    if (!nStr) return
    const n = Math.max(1, Math.min(1000, Number(nStr) || 1))
    const created: Row[] = []
    for (let i = 0; i < n; i++) {
      const empty: Record<string, any> = {}
      cols.forEach(c => { empty[c.key] = '' })
      const res = await fetch('/api/rows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId, data: empty }),
      })
      if (res.ok) {
        const { row } = await res.json()
        created.push(row)
      }
    }
    if (created.length) {
      updateRows([...rows, ...created])
    }
  }

  async function clearRow(row: Row) {
    if (readOnly || row._blank) return
    const prevData = { ...row.data }
    const empty: Record<string, any> = {}
    cols.forEach(c => { empty[c.key] = '' })
    pushUndo({ rowId: row.id, prevData, nextData: empty })
    updateRows(rows.map(r => r.id === row.id ? { ...r, data: empty } : r))
    await fetch(`/api/rows/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: empty, version: row.version }),
    })
  }

  async function applyColor(type: 'font' | 'bg', color: string) {
    if (selectedRow == null || readOnly) return
    const row = rows.find(r => r.id === selectedRow)
    if (!row || row._blank) return
    const styles = { ...(row.data.__styles || {}) }
    cols.forEach(c => {
      styles[c.key] = { ...(styles[c.key] || {}), [type]: color }
    })
    await saveCell(row, '__styles', styles)
  }

  async function openHistory(rowId?: number) {
    const rid = rowId ?? selectedRow
    const queries: Promise<any>[] = []
    if (rid && rid > 0) {
      queries.push(fetch(`/api/history?table=ExcelRow&recordId=${rid}&limit=50`).then(r => r.json()))
    }
    queries.push(fetch(`/api/history?table=ExcelSheet&recordId=${sheetId}&limit=50`).then(r => r.json()))
    const results = await Promise.all(queries)
    const merged = results.flatMap(r => r.list || []).sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime())
    setHistory(merged)
    setHistoryOpen(true)
  }

  async function restoreHistory(rowId: number, historyId: number, tableName = 'ExcelRow') {
    await fetch('/api/history/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tableName, recordId: rowId, historyId }),
    })
    setHistoryOpen(false)
    rowsCache.delete(sheetId)
    await loadAll()
  }

  function startResize(key: string, e: React.MouseEvent) {
    e.preventDefault()
    const startX = e.clientX
    const col = cols.find(c => c.key === key)
    const startW = col?.width || 100
    let latest = cols
    function onMove(ev: MouseEvent) {
      const w = Math.max(40, startW + ev.clientX - startX)
      latest = cols.map(c => c.key === key ? { ...c, width: w } : c)
      setCols(latest)
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      saveColsCache(sheetId, latest)
      fetch(colsApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ columns: latest }),
      }).catch(() => {})
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const filterValues = (openCol ? columnValues[openCol] || [] : []).filter(v =>
    !searchFilter || v.includes(searchFilter)
  )

  const isDateCol = (c: Col) => /日期|时间|出生|下款|结束|收款/.test(c.label)

  const dateGroups = useMemo(() => {
    if (!openCol) return {}
    const map: Record<number, Record<number, Record<number, number>>> = {}
    rows.forEach(r => {
      const p = parseDate(String(r.data[openCol] ?? ''))
      if (!p) return
      map[p.y] = map[p.y] || {}
      map[p.y][p.mo] = map[p.y][p.mo] || {}
      const dKey = p.d ?? 0
      map[p.y][p.mo][dKey] = (map[p.y][p.mo][dKey] || 0) + 1
    })
    return map
  }, [rows, openCol])

  const dateYears = useMemo(() => Object.keys(dateGroups).map(Number).sort((a, b) => a - b), [dateGroups])

  function setDateFilterSet(key: string, vals: string[], checked: boolean) {
    setFilters(f => {
      const set = new Set(f[key] || [])
      vals.forEach(v => checked ? set.add(v) : set.delete(v))
      return { ...f, [key]: set }
    })
  }

  function toggleExpand(key: string) {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function clearAllFilters() {
    setFilters({})
    setColorFilter(null)
    setQuery('')
    setSearchFilter('')
    setOpenCol(null)
  }

  function copySelectedRow() {
    if (selectedRow == null) return
    const row = rows.find(r => r.id === selectedRow)
    if (!row) return
    if (selectedCol) {
      const val = String(row.data[selectedCol] ?? '')
      copiedRowRef.current = { [selectedCol]: val }
      navigator.clipboard?.writeText(val).catch(() => {})
    } else {
      copiedRowRef.current = { ...row.data }
      const line = cols.map(c => String(row.data[c.key] ?? '')).join('\t')
      navigator.clipboard?.writeText(line).catch(() => {})
    }
  }

  async function pasteFromRefOrClipboard(targetRow: Row) {
    if (readOnly) return
    const data = { ...targetRow.data }
    if (copiedRowRef.current) {
      Object.assign(data, copiedRowRef.current)
    } else {
      try {
        const text = await navigator.clipboard.readText()
        if (text) {
          const matrix = parseClipboardText(text)
          if (matrix.length) {
            matrix[0].forEach((v, j) => {
              const col = cols[j]
              if (col) data[col.key] = v
            })
          }
        }
      } catch {}
    }
    if (targetRow._blank) {
      const res = await fetch('/api/rows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId, data }),
      })
      if (res.ok) {
        const { row } = await res.json()
        updateRows([...rows, row])
        setSelectedRow(row.id)
      }
    } else {
      const next = { ...targetRow, data }
      updateRows(rows.map(r => r.id === targetRow.id ? next : r))
      fetch(`/api/rows/${targetRow.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data, version: targetRow.version }),
      }).then(r => r.json()).then(d => {
        if (d.row) updateRows(rows.map(r => r.id === d.row.id ? d.row : r))
      })
    }
  }

  async function handlePaste(e: React.ClipboardEvent) {
    if (readOnly) return
    const text = e.clipboardData.getData('text/plain')
    const matrix = text ? parseClipboardText(text) : []
    e.preventDefault()

    if (selectedRow != null && !selectedCol && matrix.length > 0) {
      const idx = allRows.findIndex(r => r.id === selectedRow)
      const target = allRows[idx + 1]
      if (target) {
        const data = { ...target.data }
        matrix[0].forEach((v, j) => {
          const col = cols[j]
          if (col) data[col.key] = v
        })
        if (target._blank) {
          const res = await fetch('/api/rows', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sheetId, data }),
          })
          if (res.ok) {
            const { row } = await res.json()
            updateRows([...rows, row])
            setSelectedRow(row.id)
          }
        } else {
          updateRows(rows.map(r => r.id === target.id ? { ...r, data } : r))
          await fetch(`/api/rows/${target.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data, version: target.version }),
          })
        }
        return
      }
    }

    if (!matrix.length) return

    const startRowIdx = selectedRow != null
      ? displayed.findIndex(r => r.id === selectedRow)
      : 0
    const startColIdx = selectedCol != null
      ? cols.findIndex(c => c.key === selectedCol)
      : 0
    const rowStart = startRowIdx < 0 ? 0 : startRowIdx
    const colStart = startColIdx < 0 ? 0 : startColIdx

    const looksLikeFullTable = selectedRow == null && selectedCol == null && rowStart === 0 && colStart === 0
    let clearFirst = false
    if (looksLikeFullTable) {
      clearFirst = confirm(`粘贴 ${matrix.length} 行将覆盖整表，是否清空现有数据后粘贴？\n点“取消”则只覆盖前面 ${matrix.length} 行，其余保留。`)
    }
    if (clearFirst) {
      await fetch('/api/rows/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId }),
      })
    }

    const payload: any[] = []
    for (let i = 0; i < matrix.length; i++) {
      const targetRow = clearFirst ? null : displayed[rowStart + i]
      const data: Record<string, any> = { ...(targetRow?.data || {}) }
      for (let j = 0; j < matrix[i].length; j++) {
        const col = cols[colStart + j]
        if (!col) continue
        data[col.key] = matrix[i][j]
      }
      payload.push({ id: targetRow?.id ?? null, data })
    }

    for (const batch of chunk(payload, 500)) {
      const res = await fetch('/api/rows/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId, rows: batch }),
      })
      if (!res.ok) {
        alert('粘贴失败：' + (await res.text()))
        break
      }
    }
    rowsCache.delete(sheetId)
    await loadAll()
  }

  function handleCopy(e: React.ClipboardEvent) {
    if (selectedRow == null) return
    const row = rows.find(r => r.id === selectedRow)
    if (!row) return
    if (selectedCol) {
      const val = row.data[selectedCol] ?? ''
      copiedRowRef.current = { [selectedCol]: String(val) }
      e.clipboardData.setData('text/plain', String(val))
    } else {
      copiedRowRef.current = { ...row.data }
      const line = cols.map(c => String(row.data[c.key] ?? '')).join('\t')
      e.clipboardData.setData('text/plain', line)
    }
    e.preventDefault()
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (readOnly) return
    const tag = (e.target as HTMLElement)?.tagName
    const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      if (selectedRow != null) {
        copySelectedRow()
        e.preventDefault()
      }
      return
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      e.preventDefault()
      const target = selectedRow != null
        ? allRows[allRows.findIndex(r => r.id === selectedRow) + 1] || rows.find(r => r.id === selectedRow)
        : allRows[0]
      if (target) pasteFromRefOrClipboard(target)
      return
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault()
      undo()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      redo()
      return
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && !isInput) {
      if (selectedRow != null) {
        const r = rows.find(x => x.id === selectedRow)
        if (r) {
          e.preventDefault()
          clearRow(r)
        }
      }
    }
  }

  return (
    <div
      ref={rootRef}
      className="space-y-2 outline-none"
      onPaste={handlePaste}
      onCopy={handleCopy}
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      <div className="toolbar flex items-center gap-2 flex-wrap text-sm">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="查找…" className="border rounded px-2 py-1" />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={showYear} onChange={e => setShowYear(e.target.checked)} />
          显示年份
        </label>
        <button onClick={clearAllFilters} className="border rounded px-2 py-1">清除筛选</button>
        {!readOnly && <button onClick={addRow} className="border rounded px-2 py-1">+ 新增行</button>}
        {!readOnly && <button onClick={addColumn} className="border rounded px-2 py-1">+ 插入列</button>}
        {!readOnly && selectedCol && <button onClick={deleteColumn} className="border rounded px-2 py-1">删除选中列</button>}
        <button disabled={selectedRow == null} onClick={() => { const r = rows.find(x => x.id === selectedRow); if (r) clearRow(r) }} className="border rounded px-2 py-1 disabled:opacity-40">清除本行</button>
        <button onClick={() => openHistory()} className="border rounded px-2 py-1">历史</button>
        <button onClick={undo} className="border rounded px-2 py-1">撤销</button>
        <button onClick={redo} className="border rounded px-2 py-1">恢复</button>
        <ColorPicker label="字体色" onPick={c => applyColor('font', c)} />
        <ColorPicker label="填充色" onPick={c => applyColor('bg', c)} />
        {allSelected && <button onClick={clearAllRows} className="border rounded px-2 py-1">清除全表内容</button>}
        <span className="text-gray-500">共 {displayed.length} 行</span>
        {loading && <span className="text-blue-600">加载中…</span>}
      </div>

      {summary && (
        <div className="bg-blue-50 border border-blue-200 text-sm px-3 py-1.5 rounded">
          <strong>{summary.label}</strong>：求和 {summary.sum != null ? summary.sum.toFixed(2) : '-'}，平均值 {summary.avg != null ? summary.avg.toFixed(2) : '-'}，计数 {summary.count}
          <button onClick={() => setSummary(null)} className="ml-3 text-xs text-blue-600">关闭</button>
        </div>
      )}

      {historyOpen && (
        <div className="border rounded p-3 bg-white">
          <div className="font-bold mb-2">历史记录（最近 50 条）</div>
          <ul className="space-y-1 text-sm max-h-64 overflow-auto">
            {history.map(h => (
              <li key={h.id} className="flex justify-between">
                <span>{new Date(h.changedAt).toLocaleString()} · {h.tableName} · {h.reason}</span>
                <button onClick={() => restoreHistory(h.recordId, h.id, h.tableName)} className="text-blue-600">恢复</button>
              </li>
            ))}
          </ul>
          <button onClick={() => setHistoryOpen(false)} className="mt-2 text-gray-500">关闭</button>
        </div>
      )}

      <div
        ref={boxRef}
        className="overflow-auto border bg-white"
        style={{ height: '70vh' }}
        onScroll={e => {
          if (restoringScrollRef.current) return
          setScrollTop((e.target as HTMLDivElement).scrollTop)
        }}
      >
        <div style={{ height: totalH + 40, position: 'relative' }}>
          <table className="min-w-full text-sm" style={{ tableLayout: 'fixed', width: cols.reduce((s, c) => s + (c.width || 100), 48) }}>
            <colgroup>
              <col style={{ width: 48 }} />
              {cols.map(c => <col key={c.key} style={{ width: c.width || 100 }} />)}
            </colgroup>
            <thead style={{ position: 'sticky', top: 0, zIndex: 20, backgroundColor: '#f9fafb' }}>
              <tr>
                <th
                  className={`p-2 border text-left cursor-pointer ${allSelected ? 'bg-blue-200' : ''}`}
                  onClick={(e) => { e.stopPropagation(); setAllSelected(v => !v) }}
                >#</th>
                {cols.map(c => (
                  <th
                    key={c.key}
                    className={`p-2 border text-left relative align-top ${selectedCol === c.key ? 'bg-blue-100' : ''}`}
                    onClick={() => { setSelectedCol(c.key); calcSummary(c) }}
                  >
                    <div className="flex items-start justify-between gap-1">
                      {editingCol === c.key ? (
                        <textarea
                          autoFocus
                          rows={2}
                          value={c.label}
                          onChange={e => {
                            const next = cols.map(x => x.key === c.key ? { ...x, label: e.target.value } : x)
                            setCols(next)
                          }}
                          onBlur={async () => {
                            setEditingCol(null)
                            saveColsCache(sheetId, cols)
                            const res = await fetch(colsApi, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ columns: cols }),
                            })
                            if (!res.ok) alert('保存表头失败')
                          }}
                          className="bg-white border rounded px-1 text-sm w-24 resize-none"
                        />
                      ) : (
                        <span
                          onDoubleClick={e => { e.stopPropagation(); setEditingCol(c.key) }}
                          className="whitespace-normal break-words leading-tight"
                        >{c.label}</span>
                      )}
                      <button
                        onClick={e => { e.stopPropagation(); setOpenCol(openCol === c.key ? null : c.key); setTab('values'); setSearchFilter('') }}
                        className="text-xs text-gray-500 border rounded px-1 shrink-0"
                      >▼</button>
                    </div>
                    <div onMouseDown={e => startResize(c.key, e)} className="absolute right-0 top-0 h-full w-1 cursor-col-resize" />
                    {openCol === c.key && (
                      <div className="sheet-filter-panel absolute left-0 top-full z-30 bg-white border rounded shadow p-2 w-72 max-h-96 overflow-auto">
                        <div className="flex gap-2 text-xs border-b pb-1 mb-2">
                          <button onClick={() => setTab('values')} className={tab === 'values' ? 'text-blue-600' : ''}>按内容</button>
                          <button onClick={() => setTab('color')} className={tab === 'color' ? 'text-blue-600' : ''}>按颜色</button>
                          <button onClick={() => setTab('cond')} className={tab === 'cond' ? 'text-blue-600' : ''}>按条件</button>
                        </div>
                        {tab === 'values' && (
                          <div>
                            <input value={searchFilter} onChange={e => setSearchFilter(e.target.value)} placeholder="搜索所有" className="border rounded text-xs w-full mb-2 px-1 py-0.5" />
                            <div className="flex gap-2 text-xs mb-1">
                              <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set(filterValues) }))}>全选</button>
                              <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set() }))}>反选</button>
                              <button onClick={() => setFilters(f => { const n = { ...f }; delete n[c.key]; return n })}>清除</button>
                            </div>
                            {isDateCol(c) ? (
                              <div className="max-h-48 overflow-auto">
                                {dateYears.map(y => {
                                  const months = dateGroups[y]
                                  const yearVals = Object.entries(months).flatMap(([mo, days]) =>
                                    Object.keys(days).map(d => `${y}/${String(Number(mo)).padStart(2, '0')}/${String(Number(d)).padStart(2, '0')}`)
                                  )
                                  const yKey = `y-${y}`
                                  return (
                                    <div key={y}>
                                      <div className="flex items-center gap-1 text-xs">
                                        <button type="button" onClick={() => toggleExpand(yKey)} className="w-4">
                                          {expanded.has(yKey) ? '▾' : '▸'}
                                        </button>
                                        <input type="checkbox" onChange={e => setDateFilterSet(c.key, yearVals, e.target.checked)} />
                                        <span>{y}年 ({yearVals.length})</span>
                                      </div>
                                      {expanded.has(yKey) && Object.keys(months).map(Number).sort((a, b) => a - b).map(mo => {
                                        const days = months[mo]
                                        const monthVals = Object.keys(days).map(d => `${y}/${String(mo).padStart(2, '0')}/${String(Number(d)).padStart(2, '0')}`)
                                        const mKey = `m-${y}-${mo}`
                                        return (
                                          <div key={mo} className="ml-4">
                                            <div className="flex items-center gap-1 text-xs">
                                              <button type="button" onClick={() => toggleExpand(mKey)} className="w-4">
                                                {expanded.has(mKey) ? '▾' : '▸'}
                                              </button>
                                              <input type="checkbox" onChange={e => setDateFilterSet(c.key, monthVals, e.target.checked)} />
                                              <span>{mo}月 ({monthVals.length})</span>
                                            </div>
                                            {expanded.has(mKey) && Object.keys(days).map(Number).sort((a, b) => a - b).map(d => {
                                              const val = `${y}/${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')}`
                                              return (
                                                <label key={d} className="flex items-center gap-1 text-xs ml-4">
                                                  <input type="checkbox" checked={(filters[c.key] || new Set()).has(val)} onChange={e => setDateFilterSet(c.key, [val], e.target.checked)} />
                                                  {d}日 ({days[d]})
                                                </label>
                                              )
                                            })}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )
                                })}
                              </div>
                            ) : (
                              <div className="max-h-48 overflow-auto">
                                {filterValues.slice(0, 200).map(v => (
                                  <label key={v} className="flex items-center gap-1 text-xs py-0.5">
                                    <input type="checkbox" checked={(filters[c.key] || new Set()).has(v)} onChange={e => setFilters(f => {
                                      const set = new Set(f[c.key] || [])
                                      if (e.target.checked) set.add(v); else set.delete(v)
                                      return { ...f, [c.key]: set }
                                    })} />
                                    <span>{v || '(空)'}</span>
                                  </label>
                                ))}
                              </div>
                            )}
                            <div className="flex justify-end gap-2 mt-2">
                              <button className="border rounded px-2 py-0.5 text-xs" onClick={() => setOpenCol(null)}>取消</button>
                              <button className="bg-blue-600 text-white rounded px-2 py-0.5 text-xs" onClick={() => setOpenCol(null)}>确定</button>
                            </div>
                          </div>
                        )}
                        {tab === 'color' && (
                          <div className="text-xs text-gray-500">
                            <div>按单元格背景颜色筛选</div>
                            <div className="flex gap-2 mt-1">
                              <button onClick={() => setColorFilter(cf => cf === 'none' ? null : 'none')} className={`border rounded px-1 ${colorFilter === 'none' ? 'ring-2 ring-blue-500' : ''}`}>无</button>
                              <button onClick={() => setColorFilter(cf => cf === 'green' ? null : 'green')} className={`bg-green-200 rounded px-1 ${colorFilter === 'green' ? 'ring-2 ring-blue-500' : ''}`}>绿</button>
                              <button onClick={() => setColorFilter(cf => cf === 'red' ? null : 'red')} className={`bg-red-200 rounded px-1 ${colorFilter === 'red' ? 'ring-2 ring-blue-500' : ''}`}>红</button>
                            </div>
                          </div>
                        )}
                        {tab === 'cond' && (
                          <div className="space-y-1">
                            <input className="border rounded text-xs w-full" placeholder="条件值（包含）" onChange={e => setFilters(f => ({ ...f, [c.key]: new Set(filterValues.filter(v => v.includes(e.target.value))) }))} />
                          </div>
                        )}
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody style={{ transform: `translateY(${start * ROW_H}px)` }}>
              {visible.map((r, i) => (
                <tr
                  key={r.id}
                  style={{ ...rowStyle(r), height: ROW_H }}
                  onClick={() => { setSelectedRow(r.id); setAllSelected(false); flash(r.id) }}
                >
                  <td
                    tabIndex={0}
                    onFocus={() => setSelectedRow(r.id)}
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedRow(r.id)
                      setAllSelected(false)
                      rootRef.current?.focus()
                    }}
                    className={`p-1 border text-xs text-gray-500 cursor-pointer ${selectedRow === r.id ? 'bg-blue-100' : ''}`}
                  >
                    {r._blank ? '' : start + i + 1}
                  </td>
                  {cols.map(c => (
                    <td key={c.key} className={`p-1 border ${c.key === selectedCol ? 'bg-blue-50' : ''}`}>
                      {c.key === 'col_status' ? (
                        <select
                          disabled={readOnly}
                          value={String(r.data[c.key] ?? '')}
                          onChange={e => saveCell(r, c.key, e.target.value)}
                          className="w-full bg-transparent outline-none"
                        >
                          <option value="">—</option>
                          <option value="✅">✅</option>
                          <option value="❌">❌</option>
                          <option value="🟢">🟢</option>
                        </select>
                      ) : (
                        <input
                          disabled={readOnly}
                          data-row-id={r.id}
                          data-col-key={c.key}
                          value={displayValue(c.key, r.data[c.key])}
                          onChange={e => saveCell(r, c.key, e.target.value)}
                          onFocus={() => { setSelectedRow(r.id); setSelectedCol(c.key); setAllSelected(false) }}
                          onKeyDown={e => {
                            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
                              const row = rows.find(x => x.id === selectedRow)
                              if (row && selectedCol) {
                                const val = String(row.data[selectedCol] ?? '')
                                copiedRowRef.current = { [selectedCol]: val }
                                navigator.clipboard?.writeText(val).catch(() => {})
                                e.preventDefault()
                              }
                              return
                            }
                            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
                              e.preventDefault()
                              const target = selectedRow != null
                                ? allRows[allRows.findIndex(r => r.id === selectedRow) + 1] || rows.find(r => r.id === selectedRow)
                                : allRows[0]
                              if (target) pasteFromRefOrClipboard(target)
                              return
                            }
                            if (e.key === 'Delete' && !e.ctrlKey && !e.metaKey) {
                              e.preventDefault()
                              saveCell(r, c.key, '')
                            }
                            if (e.shiftKey && e.key === 'ArrowDown') {
                              e.preventDefault()
                              const next = allRows[allRows.findIndex(x => x.id === r.id) + 1]
                              if (next) { setSelectedRow(next.id); setSelectedCol(c.key) }
                            }
                            if (e.shiftKey && e.key === 'ArrowUp') {
                              e.preventDefault()
                              const prev = allRows[allRows.findIndex(x => x.id === r.id) - 1]
                              if (prev) { setSelectedRow(prev.id); setSelectedCol(c.key) }
                            }
                          }}
                          className="w-full bg-transparent outline-none"
                        />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function ColorPicker({ label, onPick }: { label: string; onPick: (c: string) => void }) {
  return (
    <div className="flex items-center gap-1 border rounded px-1 py-0.5">
      <span className="text-xs text-gray-500">{label}</span>
      {COLOR_PALETTE.map(c => (
        <button key={c} onClick={() => onPick(c)} className="w-4 h-4 rounded border" style={{ backgroundColor: c }} title={c} />
      ))}
    </div>
  )
}