'use client'
import { useMemo, useState } from 'react'

const WEEK = ['日', '一', '二', '三', '四', '五', '六']
const LUNAR_MONTHS = ['正','二','三','四','五','六','七','八','九','十','冬','腊']
const LUNAR_DAYS = ['初一','初二','初三','初四','初五','初六','初七','初八','初九','初十','十一','十二','十三','十四','十五','十六','十七','十八','十九','二十','廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十']
const GAN = ['甲','乙','丙','丁','戊','己','庚','辛','壬','癸']
const ZHI = ['子','丑','寅','卯','辰','巳','午','未','申','酉','戌','亥']

// 公历固定节日
const SOLAR_FESTIVALS: Record<string, string> = {
  '1-1': '元旦', '2-14': '情人节', '3-8': '妇女节', '3-12': '植树节',
  '4-1': '愚人节', '5-1': '劳动节', '5-4': '青年节', '6-1': '儿童节',
  '7-1': '建党节', '8-1': '建军节', '9-10': '教师节', '10-1': '国庆节',
  '11-11': '双十一', '12-24': '平安夜', '12-25': '圣诞节', '12-27': '防范流行病国际日',
}
// 农历固定节日（月-日）
const LUNAR_FESTIVALS: Record<string, string> = {
  '1-1': '春节', '1-15': '元宵节', '5-5': '端午节', '7-7': '七夕', '8-15': '中秋节', '9-9': '重阳节', '12-8': '腊八节',
}

function getLunar(date: Date): { monthNum: number; dayNum: number; month: string; day: string; yearGanZhi: string } {
  try {
    const parts = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      year: 'numeric', month: 'numeric', day: 'numeric',
    }).formatToParts(date)
    const get = (t: string) => parts.find(p => p.type === t)?.value || ''
    const monthNum = Number(get('month')) || 1
    const dayNum = Number(get('day')) || 1
    const y = Number(get('relatedYear')) || date.getFullYear()
    const ganIdx = (y - 4) % 10
    const zhiIdx = (y - 4) % 12
    return {
      monthNum,
      dayNum,
      month: LUNAR_MONTHS[Math.max(0, Math.min(11, monthNum - 1))] + '月',
      day: LUNAR_DAYS[Math.max(0, Math.min(29, dayNum - 1))],
      yearGanZhi: `${GAN[ganIdx]}${ZHI[zhiIdx]}`,
    }
  } catch {
    return { monthNum: 1, dayNum: 1, month: '正月', day: '初一', yearGanZhi: '' }
  }
}

function festivalOf(d: Date): string {
  const m = d.getMonth() + 1
  const day = d.getDate()
  const l = getLunar(d)
  return SOLAR_FESTIVALS[`${m}-${day}`] || LUNAR_FESTIVALS[`${l.monthNum}-${l.dayNum}`] || ''
}

export default function ChineseCalendar() {
  const today = new Date()
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1))

  const year = cursor.getFullYear()
  const month = cursor.getMonth()
  const firstWeekday = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: Array<Date | null> = []
  for (let i = 0; i < firstWeekday; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d))
  while (cells.length % 7 !== 0) cells.push(null)

  const dayOfYear = useMemo(() => {
    const start = new Date(year, 0, 1)
    return Math.floor((today.getTime() - start.getTime()) / 86400000) + 1
  }, [year, today])

  const lunarToday = getLunar(today)
  const todayFestival = festivalOf(today)

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
      <div className="flex items-start justify-between mb-4">
        <div className="flex items-center gap-4">
          <div className="w-20 h-20 rounded-2xl bg-slate-100 flex flex-col items-center justify-center">
            <span className="text-sm text-slate-500">星期日</span>
            <span className="text-4xl font-bold">{today.getDate()}</span>
          </div>
          <div>
            <div className="text-xl font-bold">{year}年{month + 1}月</div>
            <div className="text-sm text-slate-500">第{dayOfYear}天，第{Math.ceil(dayOfYear / 7)}周</div>
            <div className="text-sm text-slate-500">今天</div>
          </div>
        </div>
        <button
          onClick={() => { const d = new Date(); setCursor(new Date(d.getFullYear(), d.getMonth(), 1)) }}
          className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm"
        >返回今天</button>
      </div>

      <div className="flex items-center gap-2 mb-4">
        <select value={year} onChange={e => setCursor(new Date(Number(e.target.value), month, 1))} className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm">
          {Array.from({ length: 12 }).map((_, i) => {
            const y = today.getFullYear() - 6 + i
            return <option key={y} value={y}>{y}年</option>
          })}
        </select>
        <button onClick={() => setCursor(new Date(year, month - 1, 1))} className="w-8 h-8 rounded hover:bg-slate-100 text-lg">‹</button>
        <select value={month} onChange={e => setCursor(new Date(year, Number(e.target.value), 1))} className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm">
          {Array.from({ length: 12 }).map((_, i) => <option key={i} value={i}>{i + 1}月</option>)}
        </select>
        <button onClick={() => setCursor(new Date(year, month + 1, 1))} className="w-8 h-8 rounded hover:bg-slate-100 text-lg">›</button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-base text-slate-500 mb-1">
        {WEEK.map(w => <div key={w} className="text-center font-medium">{w}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <div key={i} className="h-16" />
          const isToday = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate()
          const l = getLunar(d)
          const fest = festivalOf(d)
          const isRed = d.getDay() === 0 || d.getDay() === 6
          return (
            <div
              key={i}
              className={`h-16 rounded-lg flex flex-col items-center justify-center text-sm ${isToday ? 'bg-emerald-500 text-white font-bold' : 'hover:bg-slate-100'}`}
              title={fest || l.day}
            >
              <span className={`text-base ${isToday ? '' : isRed ? 'text-red-500' : 'text-slate-800'}`}>{d.getDate()}</span>
              <span className={`text-xs ${isToday ? 'text-white' : fest ? 'text-emerald-600' : 'text-slate-400'}`}>{fest || l.day}</span>
            </div>
          )
        })}
      </div>

      <div className="mt-4 pt-3 border-t border-slate-100 text-slate-700">
        <div className="text-lg font-semibold">农历 {lunarToday.month}{lunarToday.day} · {lunarToday.yearGanZhi}年</div>
        {todayFestival && <div className="mt-1 text-lg font-bold text-emerald-600">今日节日：{todayFestival}</div>}
      </div>
    </div>
  )
}