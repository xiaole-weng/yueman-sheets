'use client'
import { useEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

type Col = { key: string; label: string }
type Row = { id: number; rowIndex: number; data: Record<string, any>; version: number }
type Condition = { ref?: string; formulae?: string[]; style?: any }

const fillMap: Record<string, string> = {
  FFC6EFCE: '#c6efce',
  FFFFEB9C: '#ffeb9c',
  FFFFFF00: '#ffff00',
}

function colorFromFill(style: any): string | undefined {
  const argb = style?.fill?.fgColor?.argb || style?.fill?.bgColor?.argb
  if (!argb) return undefined
  const hex = String(argb).replace('#', '').slice(-6).toUpperCase()
  return fillMap[hex] || `#${hex}`
}

function colorFromFont(style: any): string | undefined {
  const argb = style?.font?.color?.argb
  if (!argb) return undefined
  return `#${String(argb).replace('#', '').slice(-6)}`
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
  const [loading, setLoading] = useState(false)
  const parentRef = useRef<HTMLDivElement>(null)

  const PAGE = 200

  async function loadPage(offset: number) {
    setLoading(true)
    const res = await fetch(`/api/rows?sheetId=${sheetId}&offset=${offset}&limit=${PAGE}`)
    if (res.ok) {
      const data = await res.json()
      setRows(rs => offset === 0 ? data.rows : [...rs, ...data.rows])
      setTotal(data.total)
    }
    setLoading(false)
  }

  useEffect(() => { loadPage(0) }, [sheetId])

  const virtualizer = useVirtualizer({
    count: total,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 32,
    overscan: 10,
  })

  useEffect(() => {
    const items = virtualizer.getVirtualItems()
    if (!items.length) return
    const last = items[items.length - 1].index
    if (last >= rows.length - 50 && rows.length < total && !loading) {
      loadPage(rows.length)
    }
  }, [virtualizer.getVirtualItems(), rows.length, total, loading])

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
        const bg = colorFromFill(rule.style)
        const color = colorFromFont(rule.style)
        if (bg) style = { ...style, backgroundColor: bg }
        if (color) style = { ...style, color }
      }
    }
    return style
  }

  return (
    <div ref={parentRef} className="overflow-auto max-h-[70vh] border bg-white">
      <table className="min-w-full text-sm border-collapse">
        <thead className="sticky top-0 bg-gray-50 z-10">
          <tr>
            {columns.map(c => (
              <th key={c.key} className="p-2 border whitespace-nowrap text-left">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody style={{ height: virtualizer.getTotalSize(), position: 'relative', display: 'block' }}>
          {virtualizer.getVirtualItems().map(vi => {
            const row = rows[vi.index]
            if (!row) return null
            return (
              <tr
                key={row.id}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  height: vi.size,
                  transform: `translateY(${vi.start}px)`,
                  display: 'table',
                  width: '100%',
                  tableLayout: 'fixed',
                }}
              >
                {columns.map(c => (
                  <td key={c.key} className="p-1 border" style={rowStyle(row)}>
                    <input
                      disabled={readOnly}
                      value={row.data[c.key] ?? ''}
                      onChange={e => saveCell(row, c.key, e.target.value)}
                      className="w-full bg-transparent outline-none"
                    />
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}