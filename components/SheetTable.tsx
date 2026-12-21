'use client'
import { useEffect, useMemo, useRef, useState } from 'react'

type Col = { key: string; label: string; width?: number }
type Row = { id: number; rowIndex: number; data: Record<string, any>; version: number; _blank?: boolean }

const ROW_H = 34
const BLANK_COUNT = 20
const COLOR_PALETTE = [
  '#C00000','#FF0000','#FFC000','#FFFF00','#92D050',
  '#00B050','#00B0F0','#0070C0','#002060','#7030A0','#000000',
]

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
  const [openCol, setOpenCol] = useState<string | null>(null)
  const [tab, setTab] = useState<'values' | 'color' | 'cond'>('values')
  const [searchFilter, setSearchFilter] = useState('')
  const [scrollTop, setScrollTop] = useState(0)
  const [viewH, setViewH] = useState(600)
  const [selectedRow, setSelectedRow] = useState<number | null>(null)
  const [selectedCol, setSelectedCol] = useState<string | null>(null)
  const [flashRow, setFlashRow] = useState<number | null>(null)
  const [summary, setSummary] = useState<{ label: string; sum: number | null; avg: number | null; count: number } | null>(null)
  const [rangeStart, setRangeStart] = useState<{ r: number; c: number } | null>(null)
  const [rangeEnd, setRangeEnd] = useState<{ r: number; c: number } | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [merges, setMerges] = useState<string[]>([])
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

  async function loadMerges() {
    const res = await fetch(`/api/files/${sheetId}`)
    if (res.ok) {
      const data = await res.json()
      const s = data.file?.sheets?.find((x: any) => x.id === sheetId)
      if (s?.merges) setMerges(s.merges)
    }
  }

  useEffect(() => { loadAll() }, [sheetId])
  useEffect(() => { loadMerges() }, [sheetId])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    setViewH(el.clientHeight)
    const onResize = () => setViewH(el.clientHeight)
    const onUp = () => { setSelecting(false); setRangeStart(null) }
    window.addEventListener('resize', onResize)
    window.addEventListener('mouseup', onUp)
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('.sheet-filter-panel')) setOpenCol(null)
    }
    document.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('mouseup', onUp)
      document.removeEventListener('mousedown', onClick)
    }
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedRow != null) {
        const row = rows.find(r => r.id === selectedRow)
        if (row) clearRow(row)
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedRow != null) {
        const row = rows.find(r => r.id === selectedRow)
        if (row) copyRow(row)
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && selectedRow != null) {
        const row = rows.find(r => r.id === selectedRow)
        if (row) pasteRow(row)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedRow, rows, cols])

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
    return true
  }), [rows, query, filters, cols])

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

  async function addColumn() {
    if (readOnly) return
    if (!selectedCol) return alert('请先点击表头选中一列')
    const label = prompt('新列名')
    if (!label) return
    const idx = cols.findIndex(c => c.key === selectedCol) + 1
    const res = await fetch(`/api/sheets/${sheetId}/columns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, index: idx }),
    })
    if (res.ok) {
      const d = await res.json()
      setCols(d.columns)
    }
  }

  async function deleteColumn() {
    if (readOnly || !selectedCol) return
    if (!confirm('删除选中列？')) return
    const res = await fetch(`/api/sheets/${sheetId}/columns?key=${encodeURIComponent(selectedCol)}`, { method: 'DELETE' })
    if (res.ok) {
      const d = await res.json()
      setCols(d.columns)
      setSelectedCol(null)
    }
  }

  function mergeRange() {
    if (readOnly || !rangeStart || !rangeEnd) return
    const r1 = Math.min(rangeStart.r, rangeEnd.r), r2 = Math.max(rangeStart.r, rangeEnd.r)
    const c1 = Math.min(rangeStart.c, rangeEnd.c), c2 = Math.max(rangeStart.c, rangeEnd.c)
    const ref = `${String.fromCharCode(65 + c1)}${r1 + 1}:${String.fromCharCode(65 + c2)}${r2 + 1}`
    fetch(`/api/sheets/${sheetId}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref }),
    }).then(r => r.json()).then(d => {
      if (d.merges) {
        setMerges(d.merges)
        alert('已合并 ' + ref)
      }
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

  function groupDates(values: string[]) {
    const map: Record<string, Record<string, Record<string, string[]>>> = {}
    values.forEach(v => {
      const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (!m) return
      const y = m[1], mo = m[2], d = m[3]
      map[y] = map[y] || {}
      map[y][mo] = map[y][mo] || {}
      map[y][mo][d] = map[y][mo][d] || []
      map[y][mo][d].push(v)
    })
    return map
  }

  const isDateCol = (c: Col) => c.label.includes('日期') || c.label.includes('时间')

  const mergedSet = useMemo(() => new Set(merges), [merges])

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="查找…" className="border rounded px-2 py-1" />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={showYear} onChange={e => setShowYear(e.target.checked)} />
          显示年份
        </label>
        <button onClick={() => setFilters({})} className="border rounded px-2 py-1">清除筛选</button>
        {!readOnly && <button onClick={addRow} className="border rounded px-2 py-1">+ 新增行</button>}
        {!readOnly && <button onClick={addColumn} className="border rounded px-2 py-1">+ 插入列</button>}
        {!readOnly && selectedCol && <button onClick={deleteColumn} className="border rounded px-2 py-1">删除选中列</button>}
        {!readOnly && rangeStart && rangeEnd && <button onClick={mergeRange} className="border rounded px-2 py-1">合并选中</button>}
        {selectedRow != null && (
          <>
            <button onClick={() => { const r = rows.find(x => x.id === selectedRow); if (r) copyRow(r) }} className="border rounded px-2 py-1">复制行</button>
            <button onClick={() => { const r = rows.find(x => x.id === selectedRow); if (r) pasteRow(r) }} className="border rounded px-2 py-1">粘贴行</button>
            <button onClick={() => { const r = rows.find(x => x.id === selectedRow); if (r) clearRow(r) }} className="border rounded px-2 py-1">清除本行</button>
            <ColorPicker label="字体色" onPick={c => applyColor('font', c)} />
            <ColorPicker label="填充色" onPick={c => applyColor('bg', c)} />
          </>
        )}
        <span className="text-gray-500">共 {displayed.length} 行</span>
        {loading && <span className="text-blue-600">加载中…</span>}
      </div>

      {summary && (
        <div className="bg-blue-50 border border-blue-200 text-sm px-3 py-1.5 rounded">
          <strong>{summary.label}</strong>：求和 {summary.sum != null ? summary.sum.toFixed(2) : '-'}，平均值 {summary.avg != null ? summary.avg.toFixed(2) : '-'}，计数 {summary.count}
          <button onClick={() => setSummary(null)} className="ml-3 text-xs text-blue-600">关闭</button>
        </div>
      )}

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
                  <th
                    key={c.key}
                    className={`p-2 border text-left relative ${selectedCol === c.key ? 'bg-blue-100' : ''}`}
                    onClick={() => { setSelectedCol(c.key); calcSummary(c) }}
                  >
                    <div className="flex items-center gap-1">
                      <span>{c.label}</span>
                      <button
                        onClick={e => { e.stopPropagation(); setOpenCol(openCol === c.key ? null : c.key); setTab('values'); setSearchFilter('') }}
                        className="text-xs text-gray-500 border rounded px-1"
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
                                {Object.entries(groupDates(filterValues)).map(([y, months]) => (
                                  <div key={y}>
                                    <label className="flex items-center gap-1 text-xs">
                                      <input type="checkbox" onChange={e => {
                                        const vals = Object.values(months).flatMap(d => Object.values(d)).flat()
                                        setFilters(f => {
                                          const set = new Set(f[c.key] || [])
                                          if (e.target.checked) vals.forEach(v => set.add(v)); else vals.forEach(v => set.delete(v))
                                          return { ...f, [c.key]: set }
                                        })
                                      }} />
                                      {y}年
                                    </label>
                                    {Object.entries(months).map(([mo, days]) => (
                                      <div key={mo} className="ml-3">
                                        <label className="flex items-center gap-1 text-xs">
                                          <input type="checkbox" onChange={e => {
                                            const vals = Object.values(days).flat()
                                            setFilters(f => {
                                              const set = new Set(f[c.key] || [])
                                              if (e.target.checked) vals.forEach(v => set.add(v)); else vals.forEach(v => set.delete(v))
                                              return { ...f, [c.key]: set }
                                            })
                                          }} />
                                          {Number(mo)}月 ({Object.values(days).flat().length})
                                        </label>
                                        {Object.entries(days).map(([d, vals]) => (
                                          <label key={d} className="flex items-center gap-1 text-xs ml-3">
                                            <input type="checkbox" checked={vals.every(v => (filters[c.key] || new Set()).has(v))} onChange={e => setFilters(f => {
                                              const set = new Set(f[c.key] || [])
                                              if (e.target.checked) vals.forEach(v => set.add(v)); else vals.forEach(v => set.delete(v))
                                              return { ...f, [c.key]: set }
                                            })} />
                                            {Number(d)}日 ({vals.length})
                                          </label>
                                        ))}
                                      </div>
                                    ))}
                                  </div>
                                ))}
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
                              <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set() }))} className="border rounded px-1">无</button>
                              <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set(['✅']) }))} className="bg-green-200 rounded px-1">绿</button>
                              <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set(['❌']) }))} className="bg-red-200 rounded px-1">红</button>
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
                  onClick={() => { setSelectedRow(r.id); flash(r.id) }}
                >
                  <td className={`p-1 border text-xs text-gray-500 cursor-pointer ${selectedRow === r.id ? 'bg-blue-100' : ''}`}>
                    {r._blank ? '' : start + i + 1}
                  </td>
                  {cols.map((c, ci) => {
                    const inRange = rangeStart && rangeEnd &&
                      r.rowIndex >= Math.min(rangeStart.r, rangeEnd.r) &&
                      r.rowIndex <= Math.max(rangeStart.r, rangeEnd.r) &&
                      ci >= Math.min(rangeStart.c, rangeEnd.c) &&
                      ci <= Math.max(rangeStart.c, rangeEnd.c)
                    const ref = `${String.fromCharCode(65 + ci)}${r.rowIndex + 1}`
                    const isMergedStart = Array.from(mergedSet).some(m => m.startsWith(ref + ':'))
                    return (
                      <td
                        key={c.key}
                        className={`p-1 border ${inRange ? 'bg-yellow-100' : ''}`}
                        onMouseDown={() => { setRangeStart({ r: r.rowIndex, c: ci }); setRangeEnd({ r: r.rowIndex, c: ci }); setSelecting(true) }}
                        onMouseEnter={() => { if (selecting && rangeStart) setRangeEnd({ r: r.rowIndex, c: ci }) }}
                      >
                        {c.key === 'col_status' ? (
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
                    )
                  })}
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
        <button
          key={c}
          onClick={() => onPick(c)}
          className="w-4 h-4 rounded border"
          style={{ backgroundColor: c }}
          title={c}
        />
      ))}
    </div>
  )
}