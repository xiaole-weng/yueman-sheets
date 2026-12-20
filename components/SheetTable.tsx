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
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [showYear, setShowYear] = useState(true)
  const [filters, setFilters] = useState<Record<string, Set<string>>>({})
  const [openCol, setOpenCol] = useState<string | null>(null)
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

  useEffect(() => { loadAll() }, [sheetId])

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
    const status = String(row.data['col_10'] ?? '')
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
    columns.forEach(c => {
      const set = new Set<string>()
      rows.forEach(r => set.add(String(r.data[c.key] ?? '')))
      map[c.key] = Array.from(set).sort()
    })
    return map
  }, [rows, columns])

  const displayed = useMemo(() => rows.filter(r => {
    if (query && !columns.some(c => String(r.data[c.key] ?? '').includes(query))) return false
    for (const [k, set] of Object.entries(filters)) {
      if (set.size > 0 && !set.has(String(r.data[k] ?? ''))) return false
    }
    return true
  }), [rows, query, filters, columns])

  const totalH = displayed.length * ROW_H
  const start = Math.max(0, Math.floor(scrollTop / ROW_H) - 8)
  const end = Math.min(displayed.length - 1, Math.ceil((scrollTop + viewH) / ROW_H) + 8)
  const visible = displayed.slice(start, end + 1)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="查找…" className="border rounded px-2 py-1" />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={!showYear} onChange={e => setShowYear(!e.target.checked)} />
          隐藏年份
        </label>
        <button onClick={() => setFilters({})} className="border rounded px-2 py-1">清除筛选</button>
        <span className="text-gray-500">共 {displayed.length} 行</span>
        {loading && <span className="text-blue-600">加载中…</span>}
      </div>

      <div
        ref={boxRef}
        className="overflow-auto border bg-white"
        style={{ height: '70vh' }}
        onScroll={e => setScrollTop((e.target as HTMLDivElement).scrollTop)}
      >
        <div style={{ height: totalH + 40, position: 'relative' }}>
          <table className="min-w-full text-sm" style={{ tableLayout: 'auto', borderCollapse: 'collapse' }}>
            <thead
              style={{
                position: 'sticky',
                top: 0,
                zIndex: 20,
                backgroundColor: '#f9fafb',
              }}
            >
              <tr>
                {columns.map(c => (
                  <th key={c.key} className="p-2 border whitespace-nowrap text-left relative">
                    <div className="flex items-center gap-1">
                      <span>{c.label}</span>
                      <button
                        onClick={() => setOpenCol(openCol === c.key ? null : c.key)}
                        className="text-xs text-gray-500 border rounded px-1"
                      >▼</button>
                    </div>
                    {openCol === c.key && (
                      <div className="absolute left-0 top-full z-30 bg-white border rounded shadow p-2 w-48 max-h-60 overflow-auto">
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
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map(r => (
                <tr
                  key={r.id}
                  style={{ ...rowStyle(r), height: ROW_H }}
                >
                  {columns.map(c => (
                    <td key={c.key} className="p-1 border">
                      <input
                        disabled={readOnly}
                        value={displayValue(c.key, r.data[c.key])}
                        onChange={e => saveCell(r, c.key, e.target.value)}
                        className="w-full bg-transparent outline-none"
                      />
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