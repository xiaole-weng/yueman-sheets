'use client'
import { useEffect, useMemo, useRef, useState } from 'react'

type Col = { key: string; label: string }
type Row = { id: number; rowIndex: number; data: Record<string, any>; version: number }

const ROW_H = 34

export function SheetTable({
  sheetId, columns, conditions, readOnly,
}: {
  sheetId: number
  columns: Col[]
  conditions: any[]
  readOnly: boolean
}) {
  const [cols, setCols] = useState<Col[]>(columns)
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [showYear, setShowYear] = useState(true)
  const [filters, setFilters] = useState<Record<string, Set<string>>>({})
  const [openCol, setOpenCol] = useState<string | null>(null)
  const [cond, setCond] = useState<{ key: string; op: string; val: string } | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewH, setViewH] = useState(600)
  const boxRef = useRef<HTMLDivElement>(null)

  async function loadAll() {
    setLoading(true)
    const res = await fetch(`/api/rows?sheetId=${sheetId}&offset=0&limit=100000`)
    if (res.ok) {
      const data = await res.json()
      setRows(data.rows || [])
    }
    setLoading(false)
  }

  useEffect(() => {
    loadAll()
  }, [sheetId])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    setViewH(el.clientHeight)
    const onResize = () => setViewH(el.clientHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function saveCell(row: Row, key: string, value: any) {
    if (readOnly) return
    const next = { ...row, data: { ...row.data, [key]: value } }
    setRows(rs => rs.map(r => r.id === row.id ? next : r))
    fetch(`/api/rows/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: next.data, version: row.version }),
    }).then(r => r.json()).then(d => {
      if (d.row) setRows(rs => rs.map(r => r.id === d.row.id ? d.row : r))
    })
  }

  function rowStyle(row: Row): React.CSSProperties {
    const status = String(row.data['col_status'] ?? row.data['col_10'] ?? '')
    if (status === '✅') return { backgroundColor: '#c6efce' }
    if (status === '❌') return { backgroundColor: '#ffeb9c' }
    if (status === '🟢') return { color: '#1d4ed8' }
    return {}
  }

  function displayValue(key: string, v: any) {
    if (!showYear && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(5)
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
    if (cond && cond.key && cond.val) {
      const v = String(r.data[cond.key] ?? '')
      if (cond.op === 'eq' && v !== cond.val) return false
      if (cond.op === 'neq' && v === cond.val) return false
      if (cond.op === 'contains' && !v.includes(cond.val)) return false
      if (cond.op === 'gt' && !(Number(v) > Number(cond.val))) return false
      if (cond.op === 'lt' && !(Number(v) < Number(cond.val))) return false
      if (cond.op === 'empty' && v !== '') return false
    }
    return true
  }), [rows, query, filters, cond, cols])

  const totalH = displayed.length * ROW_H
  const start = Math.max(0, Math.floor(scrollTop / ROW_H) - 8)
  const end = Math.min(displayed.length - 1, Math.ceil((scrollTop + viewH) / ROW_H) + 8)
  const visible = displayed.slice(start, end + 1)

  function renameCol(key: string, label: string) {
    const next = cols.map(c => c.key === key ? { ...c, label } : c)
    setCols(next)
    fetch(`/api/sheets/${sheetId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ columns: next }),
    })
  }

  async function addRow() {
    if (readOnly) return
    const empty: Record<string, any> = {}
    cols.forEach(c => { empty[c.key] = '' })
    const res = await fetch('/api/rows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sheetId, data: empty }),
    })
    if (res.ok) {
      const { row } = await res.json()
      setRows(rs => [...rs, row])
    }
  }

  function onPaste(e: React.ClipboardEvent) {
    if (readOnly) return
    const text = e.clipboardData.getData('text/plain')
    if (!text) return
    e.preventDefault()
    const grid = text.split('\n').map(l => l.split('\t'))
    const startIdx = start
    grid.forEach((line, i) => {
      const row = rows[startIdx + i]
      if (!row) return
      line.forEach((val, j) => {
        const c = cols[j]
        if (c) saveCell(row, c.key, val)
      })
    })
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="查找…" className="border rounded px-2 py-1" />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={!showYear} onChange={e => setShowYear(!e.target.checked)} />
          隐藏年份
        </label>
        <button onClick={() => setFilters({})} className="border rounded px-2 py-1">清除筛选</button>
        {!readOnly && <button onClick={addRow} className="border rounded px-2 py-1">+ 新增行</button>}
        <span className="text-gray-500">共 {displayed.length} 行</span>
        {loading && <span className="text-blue-600">加载中…</span>}
      </div>

      <div
        ref={boxRef}
        className="overflow-auto border bg-white"
        style={{ height: '70vh' }}
        onScroll={e => setScrollTop((e.target as HTMLDivElement).scrollTop)}
        onPaste={onPaste}
      >
        <div style={{ height: totalH + 40, position: 'relative' }}>
          <table className="min-w-full text-sm" style={{ tableLayout: 'auto' }}>
            <thead
              style={{
                position: 'sticky',
                top: 0,
                zIndex: 20,
                backgroundColor: '#f9fafb',
              }}
            >
              <tr>
                {cols.map(c => (
                  <th key={c.key} className="p-2 border whitespace-nowrap text-left relative">
                    <div className="flex items-center gap-1">
                      <input
                        value={c.label}
                        onChange={e => renameCol(c.key, e.target.value)}
                        className="border-none bg-transparent outline-none font-medium w-20"
                      />
                      <button
                        onClick={() => setOpenCol(openCol === c.key ? null : c.key)}
                        className="text-xs text-gray-500 border rounded px-1"
                      >▼</button>
                    </div>
                    {openCol === c.key && (
                      <div className="absolute left-0 top-full z-30 bg-white border rounded shadow p-2 w-56 max-h-72 overflow-auto">
                        <div className="flex gap-2 mb-2">
                          <button className="border rounded px-2 py-0.5 text-xs" onClick={() => setRows(rs => [...rs].sort((a, b) => String(a.data[c.key] ?? '').localeCompare(String(b.data[c.key] ?? ''))))}>升序</button>
                          <button className="border rounded px-2 py-0.5 text-xs" onClick={() => setRows(rs => [...rs].sort((a, b) => String(b.data[c.key] ?? '').localeCompare(String(a.data[c.key] ?? ''))))}>降序</button>
                        </div>
                        <div className="text-xs text-gray-500 mb-1">按值筛选</div>
                        {(columnValues[c.key] || []).slice(0, 100).map(v => (
                          <label key={v} className="flex items-center gap-1 text-xs py-0.5">
                            <input
                              type="checkbox"
                              checked={(filters[c.key] || new Set()).has(v)}
                              onChange={e => {
                                setFilters(f => {
                                  const set = new Set(f[c.key] || [])
                                  if (e.target.checked) set.add(v); else set.delete(v)
                                  return { ...f, [c.key]: set }
                                })
                              }}
                            />
                            <span>{v || '(空)'}</span>
                          </label>
                        ))}
                        <div className="text-xs text-gray-500 mt-2 mb-1">条件筛选</div>
                        <div className="flex gap-1">
                          <select className="border rounded text-xs" onChange={e => setCond({ key: c.key, op: e.target.value, val: cond?.val || '' })}>
                            <option value="eq">等于</option>
                            <option value="neq">不等于</option>
                            <option value="contains">包含</option>
                            <option value="gt">大于</option>
                            <option value="lt">小于</option>
                            <option value="empty">为空</option>
                          </select>
                          <input className="border rounded text-xs flex-1" placeholder="值" onChange={e => setCond(cd => ({ key: c.key, op: cd?.op || 'eq', val: e.target.value }))} />
                        </div>
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody style={{ transform: `translateY(${start * ROW_H}px)` }}>
              {visible.map(r => (
                <tr key={r.id} style={{ ...rowStyle(r), height: ROW_H }}>
                  {cols.map(c => (
                    <td key={c.key} className="p-1 border">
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
                          value={displayValue(c.key, r.data[c.key])}
                          onChange={e => saveCell(r, c.key, e.target.value)}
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