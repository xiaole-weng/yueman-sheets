'use client'
import { useEffect, useMemo, useRef, useState } from 'react'

type Col = { key: string; label: string }
type Row = { id: number; rowIndex: number; data: Record<string, any>; version: number }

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
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(600)
  const containerRef = useRef<HTMLDivElement>(null)
  const ROW_H = 34
  const OVERSCAN = 10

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
    if (containerRef.current) {
      setViewportHeight(containerRef.current.clientHeight)
    }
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

  const displayed = useMemo(() => rows.filter(r => {
    if (query && !columns.some(c => String(r.data[c.key] ?? '').includes(query))) return false
    return true
  }), [rows, query, columns])

  const totalHeight = displayed.length * ROW_H
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN)
  const endIndex = Math.min(displayed.length - 1, Math.ceil((scrollTop + viewportHeight) / ROW_H) + OVERSCAN)
  const visibleRows = displayed.slice(startIndex, endIndex + 1)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="查找…" className="border rounded px-2 py-1" />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={!showYear} onChange={e => setShowYear(!e.target.checked)} />
          隐藏年份
        </label>
        <span className="text-gray-500">共 {displayed.length} 行</span>
        {loading && <span className="text-blue-600">加载中…</span>}
      </div>

      <div
        ref={containerRef}
        className="overflow-auto max-h-[75vh] border bg-white"
        onScroll={e => setScrollTop((e.target as HTMLDivElement).scrollTop)}
      >
        <div style={{ height: totalHeight, position: 'relative' }}>
          <table className="min-w-full text-sm" style={{ position: 'sticky', top: 0, zIndex: 20, background: '#f9fafb' }}>
            <thead>
              <tr>
                {columns.map(c => (
                  <th key={c.key} className="p-2 border whitespace-nowrap text-left">{c.label}</th>
                ))}
              </tr>
            </thead>
          </table>

          <div style={{ position: 'absolute', top: 34, left: 0, right: 0 }}>
            <table className="min-w-full text-sm">
              <tbody>
                {visibleRows.map(r => (
                  <tr key={r.id} style={{ ...rowStyle(r), height: ROW_H }}>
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
    </div>
  )
}