'use client'
import { useEffect, useMemo, useRef, useState } from 'react'

type Col = { key: string; label: string }
type Row = { id: number; rowIndex: number; data: Record<string, any>; version: number }
type Condition = { ref?: string; formulae?: string[]; style?: any }

function colorForRule(rule: Condition): { bg?: string; color?: string } {
  const f = rule.formulae?.[0] || ''
  if (f.includes('✅')) return { bg: '#c6efce' }
  if (f.includes('❌')) return { bg: '#ffeb9c' }
  if (f.includes('🟢')) return { color: '#1d4ed8' }
  return {}
}

export function SheetTable({
  sheetId, columns, conditions, readOnly,
}: {
  sheetId: number
  columns: Col[]
  conditions: Condition[]
  readOnly: boolean
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [showYear, setShowYear] = useState(true)
  const PAGE = 200

  async function load(off: number) {
    setLoading(true)
    const res = await fetch(`/api/rows?sheetId=${sheetId}&offset=${off}&limit=${PAGE}`)
    if (res.ok) {
      const data = await res.json()
      setRows(data.rows || [])
      setTotal(data.total || 0)
      setOffset(off)
    }
    setLoading(false)
  }

  useEffect(() => { load(0) }, [sheetId])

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

  function cellColor(row: Row, key: string): React.CSSProperties {
    const v = String(row.data[key] ?? '')
    if (v === '✅') return { backgroundColor: '#c6efce' }
    if (v === '❌') return { backgroundColor: '#ffeb9c' }
    if (v === '🟢') return { color: '#1d4ed8' }
    if (key === 'col_10') {
      if (v === '✅') return { backgroundColor: '#c6efce' }
      if (v === '❌') return { backgroundColor: '#ffeb9c' }
    }
    return {}
  }

  function displayValue(v: any) {
    if (!showYear && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
      return v.slice(5)
    }
    return v ?? ''
  }

  const displayed = useMemo(() => rows.filter(r => {
    if (query && !columns.some(c => String(r.data[c.key] ?? '').includes(query))) return false
    for (const [k, fv] of Object.entries(filters)) {
      if (fv && !String(r.data[k] ?? '').includes(fv)) return false
    }
    return true
  }), [rows, query, filters, columns])

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="查找…"
          className="border rounded px-2 py-1"
        />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={!showYear} onChange={e => setShowYear(!e.target.checked)} />
          隐藏年份
        </label>
        <button disabled={offset === 0 || loading} onClick={() => load(Math.max(0, offset - PAGE))} className="border rounded px-2 py-1">上一页</button>
        <button disabled={offset + PAGE >= total || loading} onClick={() => load(offset + PAGE)} className="border rounded px-2 py-1">下一页</button>
        <span className="text-gray-500">第 {offset + 1} - {Math.min(offset + PAGE, total)} 行 / 共 {total} 行</span>
      </div>

      <div className="overflow-auto max-h-[70vh] border bg-white">
        <table className="min-w-full text-sm" style={{ tableLayout: 'auto' }}>
          <thead className="sticky top-0 bg-gray-50 z-10">
            <tr>
              {columns.map(c => (
                <th key={c.key} className="p-2 border whitespace-nowrap text-left">{c.label}</th>
              ))}
            </tr>
            <tr>
              {columns.map(c => (
                <th key={c.key} className="p-1 border">
                  <input
                    value={filters[c.key] || ''}
                    onChange={e => setFilters(f => ({ ...f, [c.key]: e.target.value }))}
                    placeholder="筛选"
                    className="w-full border rounded px-1 py-0.5 text-xs"
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {displayed.map(r => (
              <tr key={r.id}>
                {columns.map(c => {
                  const style = cellColor(r, c.key)
                  return (
                    <td key={c.key} className="p-1 border" style={style}>
                      <input
                        disabled={readOnly}
                        value={displayValue(r.data[c.key])}
                        onChange={e => saveCell(r, c.key, e.target.value)}
                        className="w-full bg-transparent outline-none"
                        style={{ minWidth: 40 }}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}