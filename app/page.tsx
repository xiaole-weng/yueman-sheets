'use client'
import { useEffect, useMemo, useState } from 'react'

type Memo = { id: string; text: string; createdAt: number }
const MEMO_KEY = 'yueman_memos_home_v1'

export default function HomePage() {
  const [now, setNow] = useState('')
  const [items, setItems] = useState<any[]>([])
  const [memos, setMemos] = useState<Memo[]>([])
  const [memoText, setMemoText] = useState('')
  const [cursor, setCursor] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })

  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toLocaleString('zh-CN', { hour12: false })), 1000)
    setNow(new Date().toLocaleString('zh-CN', { hour12: false }))
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    fetch('/api/share')
      .then(r => r.ok ? r.json() : { items: [] })
      .then((d: any) => setItems(Array.isArray(d?.items) ? d.items : []))
      .catch(() => {})
    try {
      const raw = localStorage.getItem(MEMO_KEY)
      if (raw) setMemos(JSON.parse(raw))
    } catch {}
  }, [])

  useEffect(() => {
    try { localStorage.setItem(MEMO_KEY, JSON.stringify(memos)) } catch {}
  }, [memos])

  const today = new Date()
  const year = cursor.getFullYear()
  const month = cursor.getMonth()
  const grid = useMemo(() => {
    const first = new Date(year, month, 1)
    const firstWeekday = (first.getDay() + 6) % 7
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells: Array<Date | null> = []
    for (let i = 0; i < firstWeekday; i++) cells.push(null)
    for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d))
    while (cells.length % 7 !== 0) cells.push(null)
    return cells
  }, [year, month])

  function addMemo() {
    if (!memoText.trim()) return
    setMemos([{ id: String(Date.now()), text: memoText.trim(), createdAt: Date.now() }, ...memos])
    setMemoText('')
  }
  function delMemo(id: string) { setMemos(memos.filter(m => m.id !== id)) }

  return (
    <div className="max-w-6xl mx-auto p-4">
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-lg font-semibold">日历</span>
            <div className="flex items-center gap-1">
              <button onClick={() => setCursor(new Date(year, month - 1, 1))} className="w-7 h-7 rounded hover:bg-slate-100">‹</button>
              <button onClick={() => { const d = new Date(); setCursor(new Date(d.getFullYear(), d.getMonth(), 1)) }} className="px-2 py-0.5 rounded bg-slate-100 text-xs">今天</button>
              <button onClick={() => setCursor(new Date(year, month + 1, 1))} className="w-7 h-7 rounded hover:bg-slate-100">›</button>
            </div>
          </div>
          <div className="text-sm text-slate-600 mb-2">{year}年{month + 1}月</div>
          <div className="grid grid-cols-7 gap-1 text-xs text-slate-400 mb-1">
            {['一','二','三','四','五','六','日'].map(w => <div key={w} className="text-center">{w}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {grid.map((d, i) => {
              const isToday = !!d && d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate()
              return (
                <div key={i} className={`h-8 flex items-center justify-center rounded text-xs ${d ? (isToday ? 'bg-emerald-400 text-white font-bold' : 'text-slate-700 hover:bg-slate-100') : ''}`}>
                  {d ? d.getDate() : ''}
                </div>
              )
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <div className="text-lg font-semibold mb-2">共享</div>
          {items.length === 0 ? <div className="h-40" /> : (
            <ul className="space-y-2 max-h-52 overflow-auto">
              {items.map(it => (
                <li key={it.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <span className="text-sm truncate">{it.title}</span>
                  {it.type === 'link' && it.url && <a href={it.url} target="_blank" rel="noreferrer" className="text-blue-600 text-xs shrink-0">打开</a>}
                  {it.type === 'file' && it.fileId && <a href={`/api/files/${it.fileId}`} target="_blank" rel="noreferrer" className="text-blue-600 text-xs shrink-0">查看</a>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col justify-center items-center">
          <div className="text-lg font-semibold mb-2">时间</div>
          <div className="text-3xl font-bold text-blue-700" suppressHydrationWarning>{now}</div>
          <div className="text-xs text-slate-400 mt-2">北京时间</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <div className="text-lg font-semibold mb-2">备忘录</div>
          <div className="flex gap-2 mb-2">
            <input
              className="border border-slate-300 rounded-lg p-2 flex-1 text-sm"
              placeholder="输入备忘内容"
              value={memoText}
              onChange={e => setMemoText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addMemo() }}
            />
            <button onClick={addMemo} className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-lg text-sm">添加</button>
          </div>
          {memos.length > 0 ? (
            <ul className="space-y-1 max-h-40 overflow-auto">
              {memos.map(m => (
                <li key={m.id} className="flex items-center justify-between gap-2 text-sm bg-slate-50 rounded px-2 py-1">
                  <span className="break-words">{m.text}</span>
                  <button onClick={() => delMemo(m.id)} className="text-red-500 text-xs">删除</button>
                </li>
              ))}
            </ul>
          ) : <div className="text-xs text-slate-400">暂无备忘</div>}
        </div>
      </div>
    </div>
  )
}