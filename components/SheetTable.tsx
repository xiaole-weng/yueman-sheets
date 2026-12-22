'use client'
import { useEffect, useMemo, useRef, useState } from 'react'

type Column = {
  key: string
  title?: string
  name?: string
  width?: number
  [k: string]: any
}

type Props = {
  sheetId: number
  columns: Column[]
  conditions?: any[]
  readOnly?: boolean
  pageId?: number
  mode?: 'sheet' | 'page'
}

type RowData = Record<string, any>

type TreeNode = {
  key: string
  label: string
  count: number
  level: 'year' | 'month' | 'day' | 'other'
  order: number
  children: TreeNode[]
}

function parseDateParts(raw: string) {
  const s = String(raw ?? '').trim()
  const m = s.match(/^(\d{4})\s*[年\-\/]\s*(\d{1,2})\s*(?:[月\-\/]\s*(\d{1,2})\s*日?)?/)
  if (!m) return null
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: m[3] ? Number(m[3]) : null,
  }
}

function buildDateTree(values: { value: string; count: number }[]): TreeNode[] {
  const yearMap = new Map<number, Map<number, Map<number | null, number>>>()
  for (const { value, count } of values) {
    const p = parseDateParts(value)
    if (!p) continue
    if (!yearMap.has(p.year)) yearMap.set(p.year, new Map())
    const months = yearMap.get(p.year)!
    if (!months.has(p.month)) months.set(p.month, new Map())
    const days = months.get(p.month)!
    const dayKey = p.day ?? null
    days.set(dayKey, (days.get(dayKey) ?? 0) + count)
  }

  const years = Array.from(yearMap.keys()).sort((a, b) => a - b)
  return years.map((year) => {
    const monthsMap = yearMap.get(year)!
    const monthKeys = Array.from(monthsMap.keys()).sort((a, b) => a - b)
    const monthNodes: TreeNode[] = monthKeys.map((month) => {
      const daysMap = monthsMap.get(month)!
      const dayKeys = Array.from(daysMap.keys()).sort((a, b) => {
        if (a === null) return 1
        if (b === null) return -1
        return a - b
      })
      const monthCount = dayKeys.reduce((sum, d) => sum + (daysMap.get(d) ?? 0), 0)
      const dayNodes: TreeNode[] = dayKeys
        .filter((d): d is number => d !== null)
        .map((day) => ({
          key: `${year}-${month}-${day}`,
          label: `${day}日`,
          count: daysMap.get(day) ?? 0,
          level: 'day',
          order: day,
          children: [],
        }))
      return {
        key: `${year}-${month}`,
        label: `${month}月`,
        count: monthCount,
        level: 'month',
        order: month,
        children: dayNodes,
      }
    })
    const yearCount = monthNodes.reduce((sum, m) => sum + m.count, 0)
    return {
      key: `${year}`,
      label: `${year}年`,
      count: yearCount,
      level: 'year',
      order: year,
      children: monthNodes,
    }
  })
}

function parseClipboardText(text: string): string[][] {
  const rows = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  while (rows.length && rows[rows.length - 1] === '') rows.pop()
  return rows.map((r) => r.split('\t'))
}

function readClipboard(clipboardData: DataTransfer): string[][] {
  const text = clipboardData.getData('text/plain')
  if (text) return parseClipboardText(text)
  const html = clipboardData.getData('text/html')
  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return Array.from(doc.querySelectorAll('tr')).map((tr) =>
      Array.from(tr.querySelectorAll('th,td')).map((td) => (td.textContent ?? '').trim())
    )
  }
  return []
}

export function SheetTable({ sheetId, columns, readOnly, pageId, mode = 'sheet' }: Props) {
  const [rows, setRows] = useState<RowData[]>([])
  const [loading, setLoading] = useState(true)
  const [selection, setSelection] = useState<{ row: number; col: number } | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterValues, setFilterValues] = useState<{ value: string; count: number }[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [selectedFilter, setSelectedFilter] = useState<Set<string>>(new Set())
  const containerRef = useRef<HTMLDivElement>(null)

  const safeColumns = useMemo<Column[]>(() => {
    if (columns && columns.length > 0) return columns
    if (mode === 'page') {
      return [
        { key: 'col0', title: 'A', width: 140 },
        { key: 'col1', title: 'B', width: 140 },
        { key: 'col2', title: 'C', width: 140 },
      ]
    }
    return []
  }, [columns, mode])

  async function loadRows() {
    setLoading(true)
    try {
      const q = mode === 'page' && pageId ? `?pageId=${pageId}` : `?sheetId=${sheetId}`
      const res = await fetch(`/api/rows${q}`)
      if (res.ok) {
        const data = await res.json()
        setRows(data.rows || [])
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadRows()
  }, [sheetId, pageId, mode])

  // 构建日期筛选项
  useEffect(() => {
    const dateCol = safeColumns.find((c) => /date|日期|时间/i.test(c.key + (c.title || '')))
    if (!dateCol) return
    const map = new Map<string, number>()
    for (const r of rows) {
      const v = r.data?.[dateCol.key] ?? r[dateCol.key]
      if (v == null || v === '') continue
      const s = String(v)
      if (!parseDateParts(s)) continue
      map.set(s, (map.get(s) ?? 0) + 1)
    }
    const vals = Array.from(map.entries()).map(([value, count]) => ({ value, count }))
    setFilterValues(vals)
    const tree = buildDateTree(vals)
    setExpanded(new Set(tree.map((y) => y.key))) // 默认只展开年，月/日折叠
  }, [rows, safeColumns])

  const dateTree = useMemo(() => buildDateTree(filterValues), [filterValues])

  const displayedRows = useMemo(() => {
    if (selectedFilter.size === 0) return rows
    return rows.filter((r) => {
      const dateCol = safeColumns.find((c) => /date|日期|时间/i.test(c.key + (c.title || '')))
      if (!dateCol) return true
      const s = String(r.data?.[dateCol.key] ?? r[dateCol.key] ?? '')
      return selectedFilter.has(s)
    })
  }, [rows, selectedFilter, safeColumns])

  async function saveCell(rowIndex: number, colKey: string, value: string) {
    if (readOnly) return
    const row = displayedRows[rowIndex]
    if (!row) return
    const nextData = { ...(row.data || {}), [colKey]: value }
    setRows((prev) => {
      const target = prev.find((r) => r.id === row.id)
      if (!target) return prev
      return prev.map((r) => (r.id === row.id ? { ...r, data: nextData } : r))
    })
    await fetch(`/api/rows/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: nextData }),
    })
  }

  async function pasteMatrix(matrix: string[][], startRow: number, startCol: number) {
    if (readOnly || !matrix.length) return

    // 整表粘贴：清空 + 批量写入
    if (startRow === 0 && startCol === 0 && matrix.length >= displayedRows.length && matrix[0].length >= safeColumns.length) {
      await fetch('/api/rows/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'page' ? { pageId } : { sheetId }),
      })
    }

    const payloadRows: any[] = []
    for (let i = 0; i < matrix.length; i++) {
      const targetRow = displayedRows[startRow + i]
      const data: Record<string, any> = { ...(targetRow?.data || {}) }
      for (let j = 0; j < matrix[i].length; j++) {
        const col = safeColumns[startCol + j]
        if (!col) continue
        data[col.key] = matrix[i][j]
      }
      payloadRows.push({ id: targetRow?.id, data })
    }

    if (mode === 'page' && pageId) {
      await fetch('/api/rows/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageId, rows: payloadRows }),
      })
    } else {
      await fetch('/api/rows/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId, rows: payloadRows }),
      })
    }
    await loadRows()
  }

  function renderNode(node: TreeNode): JSX.Element {
    const isOpen = expanded.has(node.key)
    const hasChildren = node.children.length > 0
    return (
      <div key={node.key} style={{ paddingLeft: node.level === 'year' ? 0 : node.level === 'month' ? 16 : 32 }}>
        <div className="flex items-center gap-1">
          {hasChildren ? (
            <button
              type="button"
              onClick={() =>
                setExpanded((prev) => {
                  const next = new Set(prev)
                  if (next.has(node.key)) next.delete(node.key)
                  else next.add(node.key)
                  return next
                })
              }
            >
              {isOpen ? '▾' : '▸'}
            </button>
          ) : (
            <span className="inline-block w-3" />
          )}
          <input
            type="checkbox"
            checked={selectedFilter.has(node.key)}
            onChange={(e) => {
              setSelectedFilter((prev) => {
                const next = new Set(prev)
                if (e.target.checked) next.add(node.key)
                else next.delete(node.key)
                return next
              })
            }}
          />
          <span>
            {node.label} ({node.count})
          </span>
        </div>
        {hasChildren && isOpen && node.children.map(renderNode)}
      </div>
    )
  }

  return (
    <div className="border rounded bg-white">
      <div className="flex items-center justify-between px-3 py-2 border-b">
        <button type="button" className="text-sm border rounded px-2 py-1" onClick={() => setFilterOpen((v) => !v)}>
          筛选
        </button>
        <span className="text-xs text-gray-500">共 {displayedRows.length} 行</span>
      </div>

      {filterOpen && (
        <div className="p-3 border-b">
          <div className="flex gap-2 mb-2">
            <button type="button" className="text-xs border rounded px-2 py-0.5" onClick={() => setSelectedFilter(new Set(filterValues.map((v) => v.value)))}>全选</button>
            <button type="button" className="text-xs border rounded px-2 py-0.5" onClick={() => setSelectedFilter(new Set())}>清除</button>
          </div>
          <div className="max-h-64 overflow-auto text-sm">{dateTree.map(renderNode)}</div>
        </div>
      )}

      <div
        ref={containerRef}
        tabIndex={0}
        className="overflow-auto"
        onPaste={async (e) => {
          const data = readClipboard(e.clipboardData)
          if (!data.length) return
          e.preventDefault()
          const startRow = selection?.row ?? 0
          const startCol = selection?.col ?? 0
          await pasteMatrix(data, startRow, startCol)
        }}
        onCopy={(e) => {
          if (!selection) return
          const r = displayedRows[selection.row]
          if (!r) return
          const col = safeColumns[selection.col]
          if (!col) return
          e.clipboardData.setData('text/plain', String(r.data?.[col.key] ?? r[col.key] ?? ''))
          e.preventDefault()
        }}
      >
        <table className="min-w-full text-sm border-collapse">
          <thead>
            <tr>
              {safeColumns.map((c, idx) => (
                <th
                  key={c.key ?? idx}
                  className="border px-2 py-1 bg-gray-50 text-left"
                  style={{ width: c.width }}
                >
                  {c.title || c.name || c.label || c.key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={safeColumns.length} className="p-4 text-center text-gray-500">加载中…</td></tr>
            ) : displayedRows.length === 0 ? (
              <tr><td colSpan={safeColumns.length} className="p-4 text-center text-gray-500">暂无数据，可直接粘贴</td></tr>
            ) : (
              displayedRows.map((r, rowIndex) => (
                <tr key={r.id}>
                  {safeColumns.map((c, colIndex) => (
                    <td
                      key={c.key}
                      className={`border px-2 py-1 ${selection?.row === rowIndex && selection?.col === colIndex ? 'outline outline-2 outline-blue-500' : ''}`}
                      onClick={() => setSelection({ row: rowIndex, col: colIndex })}
                    >
                      <input
                        className="w-full bg-transparent outline-none"
                        value={String(r.data?.[c.key] ?? r[c.key] ?? '')}
                        readOnly={readOnly}
                        onChange={(e) => saveCell(rowIndex, c.key, e.target.value)}
                      />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}