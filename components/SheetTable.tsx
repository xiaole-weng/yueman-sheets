'use client'
import { useEffect, useMemo, useState } from 'react'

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
  const [filterCol, setFilterCol] = useState('')
  const [filterVal, setFilterVal] = useState('')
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

  function rowStyle(row: Row): React.CSSProperties {
    let style: React.CSSProperties = {}
    for (const rule of conditions || []) {
      const f = rule.formulae?.[0]
      if (!f) continue
      const m = f.match(/\$?([A-Z]+)\$?\d+\s*=\s*"(.+)"/)
      if (!m) continue
      const colIdx = m[1].charCodeAt(0) - 65
      const key = `col_${colIdx}`
      if (String(row.data[key] ?? '') === m[2]) {
        const c = colorForRule(rule)
        if (c.bg) style = { ...style, backgroundColor: c.bg }
        if (c.color) style = { ...style, color: c.color }
      }
    }
    return style
  }

  const displayed = useMemo(() => rows.filter(r => {
    if (query && !columns.some(c => String(r.data[c.key] ?? '').includes(query))) return false
    if (filterCol && filterVal && String(r.data[filterCol] ?? '') !== filterVal) return false
    return true
  }), [rows, query, filterCol, filterVal, columns])

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="查找…"
          className="border rounded px-2 py-1"
        />
        <select value={filterCol} onChange={e => setFilterCol(e.target.value)} className="border rounded px-2 py-1">
          <option value="">筛选列</option>
          {columns.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <input
          value={filterVal}
          onChange={e => setFilterVal(e.target.value)}
          placeholder="筛选值"
          className="border rounded px-2 py-1"
        />
        <button disabled={offset === 0 || loading} onClick={() => load(Math.max(0, offset - PAGE))} className="border rounded px-2 py-1">上一页</button>
        <button disabled={offset + PAGE >= total || loading} onClick={() => load(offset + PAGE)} className="border rounded px-2 py-1">下一页</button>
        <span className="text-gray-500">第 {offset + 1} - {Math.min(offset + PAGE, total)} 行 / 共 {total} 行</span>
      </div>
      <div className="overflow-auto max-h-[70vh] border bg-white">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-gray-50 z-10">
            <tr>
              {columns.map(c => (
                <th key={c.key} className="p-2 border whitespace-nowrap text-left">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {displayed.map(r => (
              <tr key={r.id}>
                {columns.map(c => (
                  <td key={c.key} className="p-1 border" style={rowStyle(r)}>
                    <input
                      disabled={readOnly}
                      value={r.data[c.key] ?? ''}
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
  )
}