'use client'
import { useEffect, useMemo, useRef, useState } from 'react'

type Col = { key: string; label: string; width?: number }
type Row = { id: number; rowIndex: number; data: Record<string, any>; version: number; _blank?: boolean }

const ROW_H = 34
const BLANK_COUNT = 20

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
  const [showYear, setShowYear] = useState(false)
  const [filters, setFilters] = useState<Record<string, Set<string>>>({})
  const [cond, setCond] = useState<{ key: string; op: string; val: string } | null>(null)
  const [colorFilter, setColorFilter] = useState<'none' | 'green' | 'red' | null>(null)
  const [openCol, setOpenCol] = useState<string | null>(null)
  const [tab, setTab] = useState<'values' | 'color' | 'cond'>('values')
  const [searchFilter, setSearchFilter] = useState('')
  const [scrollTop, setScrollTop] = useState(0)
  const [viewH, setViewH] = useState(600)
  const [selectedRow, setSelectedRow] = useState<number | null>(null)
  const [flashRow, setFlashRow] = useState<number | null>(null)
  const [summary, setSummary] = useState<{ label: string; sum: number; avg: number; count: number } | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const clip = useRef<string>('')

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
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('.sheet-filter-panel')) setOpenCol(null)
    }
    document.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('mousedown', onClick)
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

  function statusKey(c: Col) {
    return c.label === '状态' || c.key === 'col_status' || c.key === 'col_10'
  }

  function statusOf(row: Row) {
    return String(
      row.data['col_status'] ??
      row.data['col_10'] ??
      row.data['col_4'] ??
      row.data['col_3'] ??
      row.data['col_5'] ??
      ''
    )
  }

  function rowStyle(row: Row): React.CSSProperties {
    const s = statusOf(row)
    const base: React.CSSProperties = {}
    if (s === '✅') base.backgroundColor = '#c6efce'
    if (s === '❌') {
      base.color = '#dc2626'
      base.fontWeight = 700
    }
    if (s === '🟢') base.color = '#1d4ed8'
    if (flashRow === row.id) base.backgroundColor = '#fde68a'
    if (selectedRow === row.id) base.backgroundColor = '#e0f2fe'
    return base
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
    if (colorFilter === 'none' && statusOf(r) !== '') return false
    if (colorFilter === 'green' && statusOf(r) !== '✅') return false
    if (colorFilter === 'red' && statusOf(r) !== '❌') return false
    return true
  }), [rows, query, filters, cond, colorFilter, cols])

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
    const vals = displayed.map(r => Number(r.data[c.key])).filter(n => !Number.isNaN(n))
    const sum = vals.reduce((a, b) => a + b, 0)
    setSummary({
      label: c.label,
      sum,
      avg: vals.length ? sum / vals.length : 0,
      count: vals.length,
    })
  }

  async function addColumn() {
    if (readOnly) return
    const label = prompt('新列名')
    if (!label) return
    const res = await fetch(`/api/sheets/${sheetId}/columns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label }),
    })
    if (res.ok) {
      const d = await res.json()
      setCols(d.columns)
    }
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

  function copyRow(row: Row) {
    clip.current = cols.map(c => String(row.data[c.key] ?? '')).join('\t')
    try { navigator.clipboard?.writeText(clip.current) } catch {}
  }

  async function pasteRow(row: Row) {
    if (!clip.current) return
    const vals = clip.current.split('\t')
    if (row._blank) {
      const data: Record<string, any> = {}
      cols.forEach((c, i) => { data[c.key] = vals[i] ?? '' })
      const res = await fetch('/api/rows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId, data }),
      })
      if (res.ok) {
        const { row: saved } = await res.json()
        setRows(rs => [...rs, saved])
      }
    } else {
      cols.forEach((c, i) => { if (vals[i] !== undefined) saveCell(row, c.key, vals[i]) })
    }
  }

  async function clearRow(row: Row) {
    if (readOnly || row._blank) return
    const empty: Record<string, any> = {}
    cols.forEach(c => { empty[c.key] = '' })
    setRows(rs => rs.map(r => r.id === row.id ? { ...r, data: empty } : r))
    await fetch(`/api/rows/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: empty, version: row.version }),
    })
  }

  function onKey(e: React.KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedRow != null) {
      const row = allRows.find(r => r.id === selectedRow)
      if (row) copyRow(row)
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && selectedRow != null) {
      const row = allRows.find(r => r.id === selectedRow)
      if (row) pasteRow(row)
    }
  }

  function startResize(key: string, e: React.MouseEvent) {
    e.preventDefault()
    const startX = e.clientX
    const col = cols.find(c => c.key === key)
    const startW = col?.width || 100
    function onMove(ev: MouseEvent) {
      const w = Math.max(40, startW + ev.clientX - startX)
      setCols(cs => cs.map(c => c.key === key ? { ...c, width: w } : c))
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const filterValues = (openCol ? columnValues[openCol] || [] : []).filter(v =>
    !searchFilter || v.includes(searchFilter)
  )

  return (
    <div className="space-y-2" tabIndex={0} onKeyDown={onKey}>
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="查找…" className="border rounded px-2 py-1" />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={showYear} onChange={e => setShowYear(e.target.checked)} />
          显示年份
        </label>
        <button onClick={() => { setFilters({}); setCond(null); setColorFilter(null) }} className="border rounded px-2 py-1">清除筛选</button>
        {!readOnly && <button onClick={addRow} className="border rounded px-2 py-1">+ 新增行</button>}
        {!readOnly && <button onClick={addColumn} className="border rounded px-2 py-1">+ 添加列</button>}
        {selectedRow != null && (
          <>
            <button onClick={() => { const r = allRows.find(x => x.id === selectedRow); if (r) copyRow(r) }} className="border rounded px-2 py-1">复制行</button>
            <button onClick={() => { const r = allRows.find(x => x.id === selectedRow); if (r) pasteRow(r) }} className="border rounded px-2 py-1">粘贴行</button>
            <button onClick={() => { const r = allRows.find(x => x.id === selectedRow); if (r) clearRow(r) }} className="border rounded px-2 py-1">清除本行</button>
          </>
        )}
        <span className="text-gray-500">共 {displayed.length} 行</span>
        {loading && <span className="text-blue-600">加载中…</span>}
        {summary && (
          <span className="text-xs text-gray-600">
            {summary.label} 求和={summary.sum.toFixed(2)} 平均值={summary.avg.toFixed(2)} 计数={summary.count}
          </span>
        )}
      </div>

      <div
        ref={boxRef}
        className="overflow-auto border bg-white"
        style={{ height: '70vh' }}
        onScroll={e => setScrollTop((e.target as HTMLDivElement).scrollTop)}
      >
        <div style={{ height: totalH + 40, position: 'relative' }}>
          <table className="min-w-full text-sm" style={{ tableLayout: 'fixed', width: cols.reduce((s, c) => s + (c.width || 100), 48) }}>
            <colgroup>
              <col style={{ width: 48 }} />
              {cols.map(c => <col key={c.key} style={{ width: c.width || 100 }} />)}
            </colgroup>
            <thead style={{ position: 'sticky', top: 0, zIndex: 20, backgroundColor: '#f9fafb' }}>
              <tr>
                <th className="p-2 border text-left">#</th>
                {cols.map(c => (
                  <th key={c.key} className="p-2 border text-left relative">
                    <div className="flex items-center gap-1">
                      <span
                        className="cursor-pointer"
                        onClick={() => calcSummary(c)}
                      >{c.label}</span>
                      <button
                        onClick={() => { setOpenCol(openCol === c.key ? null : c.key); setTab('values'); setSearchFilter('') }}
                        className="text-xs text-gray-500 border rounded px-1"
                      >▼</button>
                    </div>
                    <div
                      onMouseDown={e => startResize(c.key, e)}
                      className="absolute right-0 top-0 h-full w-1 cursor-col-resize"
                    />
                    {openCol === c.key && (
                      <div className="sheet-filter-panel absolute left-0 top-full z-30 bg-white border rounded shadow p-2 w-72 max-h-96 overflow-auto">
                        <div className="flex justify-between text-xs mb-2">
                          <button onClick={() => setRows(rs => [...rs].sort((a, b) => String(a.data[c.key] ?? '').localeCompare(String(b.data[c.key] ?? ''))))}>升序</button>
                          <button onClick={() => setRows(rs => [...rs].sort((a, b) => String(b.data[c.key] ?? '').localeCompare(String(a.data[c.key] ?? ''))))}>降序</button>
                        </div>
                        <div className="flex gap-2 text-xs border-b pb-1 mb-2">
                          <button onClick={() => setTab('values')} className={tab === 'values' ? 'text-blue-600' : ''}>按内容</button>
                          <button onClick={() => setTab('color')} className={tab === 'color' ? 'text-blue-600' : ''}>按颜色</button>
                          <button onClick={() => setTab('cond')} className={tab === 'cond' ? 'text-blue-600' : ''}>按条件</button>
                        </div>
                        {tab === 'values' && (
                          <div>
                            <input
                              value={searchFilter}
                              onChange={e => setSearchFilter(e.target.value)}
                              placeholder="搜索所有"
                              className="border rounded text-xs w-full mb-2 px-1 py-0.5"
                            />
                            <div className="flex gap-2 text-xs mb-1">
                              <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set(filterValues) }))}>全选</button>
                              <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set() }))}>反选</button>
                              <button onClick={() => setFilters(f => { const n = { ...f }; delete n[c.key]; return n })}>清除</button>
                            </div>
                            <div className="max-h-48 overflow-auto">
                              {filterValues.slice(0, 200).map(v => (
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
                              <button
                                onClick={() => setColorFilter(cf => cf === 'none' ? null : 'none')}
                                className={`w-5 h-5 rounded-full border ${colorFilter === 'none' ? 'ring-2 ring-blue-500' : ''}`}
                                title="无颜色"
                              />
                              <button
                                onClick={() => setColorFilter(cf => cf === 'green' ? null : 'green')}
                                className={`w-5 h-5 rounded-full bg-green-200 ${colorFilter === 'green' ? 'ring-2 ring-blue-500' : ''}`}
                                title="绿色"
                              />
                              <button
                                onClick={() => setColorFilter(cf => cf === 'red' ? null : 'red')}
                                className={`w-5 h-5 rounded-full bg-red-200 ${colorFilter === 'red' ? 'ring-2 ring-blue-500' : ''}`}
                                title="红色字"
                              />
                            </div>
                            <button onClick={() => setColorFilter(null)} className="text-blue-600 mt-1">清除颜色筛选</button>
                          </div>
                        )}
                        {tab === 'cond' && (
                          <div className="space-y-1">
                            <select
                              className="border rounded text-xs w-full"
                              onChange={e => setCond(cd => ({ key: c.key, op: e.target.value, val: cd?.val || '' }))}
                            >
                              <option value="eq">等于</option>
                              <option value="neq">不等于</option>
                              <option value="contains">包含</option>
                              <option value="gt">大于</option>
                              <option value="lt">小于</option>
                              <option value="empty">为空</option>
                            </select>
                            <input
                              className="border rounded text-xs w-full"
                              placeholder="值"
                              value={cond?.key === c.key ? cond?.val || '' : ''}
                              onChange={e => setCond(cd => ({ key: c.key, op: cd?.op || 'eq', val: e.target.value }))}
                            />
                            <button onClick={() => setCond(null)} className="text-blue-600 text-xs">清除条件</button>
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
                  onClick={() => { setSelectedRow(r.id); flash(r.id) }}
                >
                  <td
                    className={`p-1 border text-xs text-gray-500 cursor-pointer ${selectedRow === r.id ? 'bg-blue-100' : ''}`}
                  >
                    {r._blank ? '' : start + i + 1}
                  </td>
                  {cols.map(c => (
                    <td key={c.key} className="p-1 border">
                      {statusKey(c) ? (
                        <select
                          disabled={readOnly}
                          value={String(r.data[c.key] ?? '')}
                          onChange={e => {
                            if (r._blank) {
                              const data = Object.fromEntries(cols.map(col => [col.key, col.key === c.key ? e.target.value : '']))
                              fetch('/api/rows', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ sheetId, data }),
                              }).then(x => x.json()).then(d => { if (d.row) setRows(rs => [...rs, d.row]) })
                            } else {
                              saveCell(r, c.key, e.target.value)
                            }
                          }}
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