'use client'
import { useEffect, useMemo, useState } from 'react'

export default function SidebarCalendar() {
  const [cursor, setCursor] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [now, setNow] = useState('')

  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toLocaleString('zh-CN', { hour12: false })), 1000)
    setNow(new Date().toLocaleString('zh-CN', { hour12: false }))
    return () => clearInterval(t)
  }, [])

  const today = new Date()
  const year = cursor.getFullYear()
  const month = cursor.getMonth()

  const grid = useMemo(() => {
    const first = new Date(year, month, 1)
    const firstWeekday = (first.getDay() + 6) % 7 // 周一=0
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells: Array<{ date: Date | null; day: number | null }> = []
    for (let i = 0; i < firstWeekday; i++) cells.push({ date: null, day: null })
    for (let d = 1; d <= daysInMonth; d++) cells.push({ date: new Date(year, month, d), day: d })
    while (cells.length % 7 !== 0) cells.push({ date: null, day: null })
    return cells
  }, [year, month])

  function prevMonth() {
    setCursor(new Date(year, month - 1, 1))
  }
  function nextMonth() {
    setCursor(new Date(year, month + 1, 1))
  }
  function goToday() {
    const d = new Date()
    setCursor(new Date(d.getFullYear(), d.getMonth(), 1))
  }

  const isToday = (d: Date | null) =>
    !!d && d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate()

  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-semibold text-slate-700">{year}年 {month + 1}月</span>
        <div className="flex items-center gap-1">
          <button onClick={prevMonth} className="w-6 h-6 rounded hover:bg-slate-200 text-slate-600">‹</button>
          <button onClick={goToday} className="px-2 py-0.5 rounded bg-white border border-slate-300 text-xs text-slate-600 hover:bg-slate-100">今天</button>
          <button onClick={nextMonth} className="w-6 h-6 rounded hover:bg-slate-200 text-slate-600">›</button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-[11px] text-slate-400 mb-1">
        {['一','二','三','四','五','六','日'].map(w => (
          <div key={w} className="text-center">{w}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {grid.map((c, i) => (
          <div
            key={i}
            className={`h-6 flex items-center justify-center rounded text-[11px] ${
              c.day === null ? '' : isToday(c.date) ? 'bg-emerald-400 text-white font-bold' : 'text-slate-700 hover:bg-slate-200'
            }`}
          >
            {c.day ?? ''}
          </div>
        ))}
      </div>
      <div className="mt-2 text-[11px] text-slate-500 text-center">
        北京时间：<span suppressHydrationWarning>{now}</span>
      </div>
    </div>
  )
}