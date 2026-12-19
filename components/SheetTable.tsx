'use client'
import { useEffect, useMemo, useRef, useState } from 'react'

type Col = { key: string; label: string }
type Row = { id: number; data: Record<string, any>; version: number }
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
  sheetId, columns, conditions, initialRows, readOnly,
}: {
  sheetId: number
  columns: Col[]
  conditions: Condition[]
  initialRows: Row[]
  readOnly: boolean
}) {
  const [rows, setRows] = useState<Row[]>(initialRows)
  const timers = useRef<Record<number, any>>({})

  function saveCell(row: Row, key: string, value: any) {
    if (readOnly) return
    const next = { ...row, data: { ...row.data, [key]: value } }
    setRows(rs => rs.map(r => r.id === row.id ? next : r))
    clearTimeout(timers.current[row.id])
    timers.current[row.id] = setTimeout(async () => {
      await fetch(`/api/rows/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: next.data, version: row.version }),
      })
    }, 600)
  }

  function rowStyle(row: Row): React.CSSProperties {
    let style: React.CSSProperties = {}
    for (const rule of conditions || []) {
      const f = rule.formulae?.[0]
      if (!f) continue

      // 解析 $K1="✅" / $K13719="❌" / $F1="🟢"
      const m = f.match(/\$?([A-Z]+)\$?\d+\s*=\s*"(.+)"/)
      if (!m) continue
      const colLetter = m[1]
      const expected = m[2]
      const colIdx = colLetter.charCodeAt(0) - 65
      const key = `col_${colIdx}`
      if (String(row.data[key] ?? '') === expected) {
        const bg = colorFromFill(rule.style)
        const color = colorFromFont(rule.style)
        if (bg) style = { ...style, backgroundColor: bg }
        if (color) style = { ...style, color }
      }
    }
    return style
  }

  async function addRow() {
    if (readOnly) return
    const empty: Record<string, any> = {}
    columns.forEach(c => { empty[c.key] = '' })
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

  async function deleteRow(id: number) {
    if (readOnly || !confirm('确认删除该行？')) return
    await fetch(`/api/rows/${id}`, { method: 'DELETE' })
    setRows(rs => rs.filter(r => r.id !== id))
  }

  return (
    <div className="space-y-2">
      {!readOnly && (
        <button onClick={addRow} className="border rounded px-3 py-1 text-sm bg-blue-600 text-white">+ 新增行</button>
      )}
      <div className="overflow-auto max-h-[70vh] border bg-white">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-gray-50">
            <tr>
              {!readOnly && <th className="p-2 border">删</th>}
              {columns.map(c => <th key={c.key} className="p-2 border whitespace-nowrap text-left">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const st = rowStyle(r)
              return (
                <tr key={r.id}>
                  {!readOnly && (
                    <td className="p-1 border text-center">
                      <button onClick={() => deleteRow(r.id)} className="text-red-500">🗑️</button>
                    </td>
                  )}
                  {columns.map(c => (
                    <td key={c.key} className="p-1 border" style={st}>
                      <input
                        disabled={readOnly}
                        value={r.data[c.key] ?? ''}
                        onChange={e => saveCell(r, c.key, e.target.value)}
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
    </div>
  )
}