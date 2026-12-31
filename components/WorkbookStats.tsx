'use client'
import { useMemo, useState } from 'react'

// 工作簿统计条：独立的纯展示组件，只读取表格传进来的行/列数据，
// 不参与任何输入、选区、同步逻辑，保证出问题也影响不到表格本身。
type StatCol = { key: string; label: string }
type StatRow = { id: number; data: Record<string, any>; _temp?: boolean }

function parseDate(v: string) {
  const m = String(v ?? '').match(/^(\d{4})[\/\-年.](\d{1,2})(?:[\/\-月.](\d{1,2}))?/)
  if (m) return { y: Number(m[1]), mo: Number(m[2]), d: m[3] ? Number(m[3]) : null }
  const md = String(v ?? '').match(/^\s*(\d{1,2})\s*[\/\-月.\s]\s*(\d{1,2})\s*日?\s*$/)
  if (md) {
    const mo = Number(md[1])
    const d = Number(md[2])
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return { y: new Date().getFullYear(), mo, d }
  }
  return null
}

function normColor(c: any): string {
  const s = String(c ?? '').trim().toLowerCase()
  if (s === '' || s === 'white' || s === '#fff' || s === '#ffffff' || s === 'transparent') return '__none__'
  return s.toUpperCase()
}

function money(v: number) {
  return v.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}

export default function WorkbookStats({ rows, cols }: { rows: StatRow[]; cols: StatCol[] }) {
  // 统计范围：默认当前月份 / 当天，可用卡片上的 ▲▼ 切换
  const [statMonth, setStatMonth] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`
  })
  const [statDay, setStatDay] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
  })
  // 费用：手动填写的金额，没填按 0 算（只参与“纯利润”计算）
  const [fee, setFee] = useState('')
  const feeNum = Number(String(fee).replace(/[^\d.-]/g, '')) || 0

  const stats = useMemo(() => {
    const pickCol = (...patterns: RegExp[]) => {
      for (const re of patterns) {
        const col = cols.find(c => re.test(String(c.label ?? '')) || re.test(String(c.key ?? '')))
        if (col) return col
      }
      return null
    }
    const principalCol = pickCol(/本金/, /放款金额/, /借款金额/)
    const profitCol = pickCol(/利润/, /收益/, /利息/)
    const overdueCol = pickCol(/逾期/)
    const commissionCol = pickCol(/佣金/)
    const loanDateCol = pickCol(/下款日期|下款时间|放款日期|放款时间/, /下款|放款/)
    const payDateCol = pickCol(/收款时间|回款时间|收款日期|回款日期/, /收款|回款/)

    const [selY, selM] = statMonth.split('/').map(Number)
    const [dayY, dayM, dayD] = statDay.split('/').map(Number)
    const inSelMonth = (v: any) => {
      const p = parseDate(String(v ?? ''))
      return !!p && p.y === selY && p.mo === selM
    }
    const inSelDay = (v: any) => {
      const p = parseDate(String(v ?? ''))
      return !!p && p.y === dayY && p.mo === dayM && (p.d ?? 1) === dayD
    }

    // 本金只统计“白底/无填充 + 黑字”的格子
    const plainCell = (row: StatRow, colKey: string) => {
      const st = (((row.data.__styles || {}) as Record<string, any>)[colKey]) || {}
      const bg = normColor(st.bg)
      const font = normColor(st.font)
      return (bg === '__none__' || bg === '#FFFFFF') && (font === '__none__' || font === '#000000')
    }

    // 金额格子里常带“元/¥/千分位”，统一剥掉再转数字
    const numOf = (v: any): number | null => {
      const s = String(v ?? '').replace(/[,，\s¥￥元块]/g, '')
      if (s === '') return null
      const n = Number(s)
      return Number.isFinite(n) ? n : null
    }

    // 佣金列：只有真实数字（且不为 0）才算佣金；0 / 空白 / 复租 都不算
    const commKey = commissionCol?.key ?? ''
    const commNumber = (row: StatRow) => {
      const n = numOf(row.data[commKey])
      return n !== null && n !== 0
    }
    // 佣金列写着 0 或“复租”的，按复租统计
    const commRerent = (row: StatRow) => {
      const s = String(row.data[commKey] ?? '').trim()
      return s === '0' || s.includes('复租')
    }

    let principalSum = 0
    let principalCount = 0
    let principalDay = 0
    let profitMonth = 0
    let profitToday = 0
    let overdueMonth = 0
    let commissionMonth = 0
    let commissionDay = 0
    let rerentMonth = 0
    let rerentDay = 0

    const dataRows = rows.filter(r => !r._temp && !r.data.__deleted && !r.data.__summary && !r.data.__empty)

    dataRows.forEach(row => {
      if (principalCol && plainCell(row, principalCol.key)) {
        const raw = String(row.data[principalCol.key] ?? '').trim()
        if (raw !== '') principalCount += 1
        const n = numOf(row.data[principalCol.key])
        if (n !== null) principalSum += n
      }
      if (loanDateCol && commissionCol) {
        const loanMonth = inSelMonth(row.data[loanDateCol.key])
        const loanDay = inSelDay(row.data[loanDateCol.key])
        if (commNumber(row)) {
          const c = numOf(row.data[commKey]) ?? 0
          if (loanMonth) commissionMonth += c
          if (loanDay) commissionDay += c
          if (loanDay && principalCol) {
            const pn = numOf(row.data[principalCol.key])
            if (pn !== null) principalDay += pn
          }
        }
        if (commRerent(row) && principalCol) {
          const pn = numOf(row.data[principalCol.key]) ?? 0
          if (loanMonth) rerentMonth += pn
          if (loanDay) rerentDay += pn
        }
      }
      if (!payDateCol) return
      const sameMonth = inSelMonth(row.data[payDateCol.key])
      const sameDay = inSelDay(row.data[payDateCol.key])
      if (sameMonth && profitCol) {
        const n = numOf(row.data[profitCol.key])
        if (n !== null) profitMonth += n
      }
      if (sameDay && profitCol) {
        const n = numOf(row.data[profitCol.key])
        if (n !== null) profitToday += n
      }
      if (sameMonth && overdueCol) {
        const n = numOf(row.data[overdueCol.key])
        if (n !== null) overdueMonth += n
      }
    })

    return {
      monthLabel: `${selM}月`,
      dayLabel: `${dayM}/${dayD}`,
      principalSum,
      principalCount,
      principalDay,
      profitMonth,
      profitToday,
      overdueMonth,
      commissionMonth,
      commissionDay,
      rerentMonth,
      rerentDay,
    }
  }, [rows, cols, statMonth, statDay])

  function shiftMonth(delta: number) {
    const [y, m] = statMonth.split('/').map(Number)
    const d = new Date(y, m - 1 + delta, 1)
    setStatMonth(`${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  function shiftDay(delta: number) {
    const [y, m, dd] = statDay.split('/').map(Number)
    const d = new Date(y, m - 1, dd + delta)
    setStatDay(`${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`)
  }

  // sub 用于把日期单独放一行（卡片窄、字号放大后同一行会截断）
  function card(label: string, value: string, tone: string, valueTone: string, onShift?: (delta: number) => void, sub?: string) {
    return (
      <div className={`flex min-w-0 flex-col rounded-lg border border-slate-100 ${tone} px-2 py-1.5`}>
        <span className="flex items-start justify-between gap-1 text-[14px] leading-tight text-slate-500">
          <span className="min-w-0">
            <span className="block break-words">{label}</span>
            {sub && <span className="block break-words text-[14px] leading-tight">{sub}</span>}
          </span>
          {onShift && (
            <span className="flex shrink-0 flex-col leading-[10px]">
              <button type="button" onClick={() => onShift(1)} className="text-[10px] text-slate-400 hover:text-blue-600" title="下一个">▲</button>
              <button type="button" onClick={() => onShift(-1)} className="text-[10px] text-slate-400 hover:text-blue-600" title="上一个">▼</button>
            </span>
          )}
        </span>
        <span className={`truncate text-[16px] font-semibold tabular-nums leading-tight ${valueTone}`}>{value}</span>
      </div>
    )
  }

  return (
    <div className="grid min-h-[72px] grid-cols-12 gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-[14px] shadow-sm">
      {card('人数', String(stats.principalCount), 'bg-slate-50', 'text-slate-800')}
      <div className="flex min-w-0 flex-col rounded-lg border border-slate-100 bg-rose-50 px-2 py-1.5">
        <span className="block break-words text-[14px] leading-tight text-slate-500">费用</span>
        <input
          value={fee}
          onChange={e => setFee(e.target.value)}
          onKeyDown={e => e.stopPropagation()}
          placeholder="0"
          inputMode="decimal"
          className="w-full bg-transparent text-[16px] font-semibold leading-tight tabular-nums text-rose-700 outline-none"
        />
      </div>
      {card('总本金', money(stats.principalSum), 'bg-slate-50', 'text-slate-800')}
      {card('本金', money(stats.principalDay), 'bg-emerald-50', 'text-emerald-700', shiftDay, `${stats.dayLabel} 下款`)}
      {card('总利润', money(stats.profitMonth), 'bg-blue-50', 'text-blue-700', shiftMonth, `${stats.monthLabel} 收款`)}
      {card('纯利润', money(stats.profitMonth - stats.overdueMonth - feeNum - stats.commissionMonth), 'bg-indigo-50', 'text-indigo-700', undefined, stats.monthLabel)}
      {card('利润', money(stats.profitToday), 'bg-blue-50', 'text-blue-700', shiftDay, `${stats.dayLabel} 收款`)}
      {card('总逾期', money(stats.overdueMonth), 'bg-amber-50', 'text-amber-700', shiftMonth, `${stats.monthLabel} 收款`)}
      {card('总佣金', money(stats.commissionMonth), 'bg-violet-50', 'text-violet-700', shiftMonth, `${stats.monthLabel} 下款`)}
      {card('佣金', money(stats.commissionDay), 'bg-violet-50', 'text-violet-700', shiftDay, `${stats.dayLabel} 下款`)}
      {card('总复租', money(stats.rerentMonth), 'bg-teal-50', 'text-teal-700', shiftMonth, `${stats.monthLabel} 下款`)}
      {card('复租', money(stats.rerentDay), 'bg-teal-50', 'text-teal-700', shiftDay, `${stats.dayLabel} 下款`)}
    </div>
  )
}
