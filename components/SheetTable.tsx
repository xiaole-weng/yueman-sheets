'use client'
import { useEffect, useMemo, useState } from 'react'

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
  const [filters, setFilters] = useState<Record<string, Set<string>>>({})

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

  function cellStyle(row: Row, key: string): React.CSSProperties {
    const v = String(row.data[key] ?? '')
    if (v === '✅') return { backgroundColor: '#c6efce' }
    if (v === '❌') return { backgroundColor: '#ffeb9c' }
    if (v === '🟢') return { color: '#1d4ed8' }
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

      <div className="overflow-auto max-h-[75vh] border bg-white">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-gray-50 z-10">
            <tr>
              {columns.map(c => (
                <th key={c.key} className="p-2 border text-left whitespace-nowrap align-top">
                  <div className="font-medium">{c.label}</div>
                  <select
                    multiple
                    size={3}
                    value={Array.from(filters[c.key] || [])}
                    onChange={e => {
                      const vals = Array.from(e.target.selectedOptions).map(o => o.value)
                      setFilters(f => ({ ...f, [c.key]: new Set(vals) }))
                    }}
                    className="mt-1 w-full border rounded text-xs"
                  >
                    {columnValues[c.key]?.slice(0, 50).map(v => (
                      <option key={v} value={v}>{v || '(空)'}</option>
                    ))}
                  </select>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {displayed.map(r => (
              <tr key={r.id}>
                {columns.map(c => (
                  <td key={c.key} className="p-1 border" style={cellStyle(r, c.key)}>
                    <input
                      disabled={readOnly}
                      value={displayValue(c.key, r.data[c.key])}
                      onChange={e => saveCell(r, c.key, e.target.value)}
                      className="bg-transparent outline-none"
                      style={{ width: '100%', minWidth: 50 }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}