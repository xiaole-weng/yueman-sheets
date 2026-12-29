'use client'
import { useEffect, useState } from 'react'
import ChineseCalendar from '@/components/ChineseCalendar'

type Memo = { id: string; text: string; createdAt: number }
const MEMO_KEY = 'yueman_memos_home_v1'

export default function HomePage() {
  const [dateStr, setDateStr] = useState('')
  const [timeStr, setTimeStr] = useState('')
  const [items, setItems] = useState<any[]>([])
  const [canManageShare, setCanManageShare] = useState(false)
  const [memos, setMemos] = useState<Memo[]>([])
  const [memoText, setMemoText] = useState('')

  useEffect(() => {
    function tick() {
      const d = new Date()
      setDateStr(d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long' }))
      setTimeStr(d.toLocaleTimeString('zh-CN', { hour12: false }))
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    fetch('/api/share')
      .then(r => r.ok ? r.json() : { items: [] })
      .then((d: any) => setItems(Array.isArray(d?.items) ? d.items : []))
      .catch(() => {})
    fetch('/api/auth/me')
      .then(r => r.ok ? r.json() : {})
      .then((d: any) => setCanManageShare(d?.user?.role === 'admin' || d?.user?.role === 'super_admin'))
      .catch(() => {})
    try {
      const raw = localStorage.getItem(MEMO_KEY)
      if (raw) setMemos(JSON.parse(raw))
    } catch {}
  }, [])

  useEffect(() => {
    try { localStorage.setItem(MEMO_KEY, JSON.stringify(memos)) } catch {}
  }, [memos])

  function addMemo() {
    if (!memoText.trim()) return
    setMemos([{ id: String(Date.now()), text: memoText.trim(), createdAt: Date.now() }, ...memos])
    setMemoText('')
  }
  function delMemo(id: string) { setMemos(memos.filter(m => m.id !== id)) }

  async function deleteShare(item: any) {
    if (!confirm(`确定删除共享「${item.title}」？`)) return
    const res = await fetch(`/api/share?id=${item.id}`, { method: 'DELETE' })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok) {
      alert(data?.error || '删除共享失败')
      return
    }
    setItems(current => current.filter(share => share.id !== item.id))
  }

  return (
    <div className="max-w-6xl mx-auto p-4">
      <div className="grid md:grid-cols-2 gap-4 items-start">
        <div className="space-y-4">
          <div>
            <div className="text-lg font-semibold text-slate-700 mb-2">日历</div>
            <ChineseCalendar />
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col items-center justify-center">
            <div className="text-lg font-semibold text-slate-700 mb-2">时间</div>
            <div className="text-lg text-slate-500" suppressHydrationWarning>{dateStr}</div>
            <div className="text-5xl font-bold text-blue-700 mt-2 tabular-nums" suppressHydrationWarning>{timeStr}</div>
            <div className="text-sm text-slate-400 mt-2">北京时间</div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 h-80 flex flex-col">
            <div className="text-lg font-semibold text-slate-700 mb-2 shrink-0">共享</div>
            <div className="flex-1 overflow-auto">
              {items.length === 0 ? null : (
                <ul className="space-y-2">
                  {items.map(it => (
                    <li key={it.id} className="border-b border-slate-100 pb-2">
                      <div className="text-base font-medium truncate">{it.title}</div>
                      {it.note && <div className="text-sm text-slate-500 mt-0.5 break-words">{it.note}</div>}
                      {it.createdAt && (
                        <div className="text-xs text-slate-400 mt-0.5">
                          共享时间：{new Date(it.createdAt).toLocaleString('zh-CN', { hour12: false })}
                        </div>
                      )}
                      {/* 操作按钮紧跟内容靠左排列，不再飘到最右边 */}
                      <div className="mt-1.5 flex items-center gap-2">
                        {it.type === 'link' && it.url && (
                          <a
                            href={it.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700 transition hover:bg-blue-100 active:scale-95"
                          >打开</a>
                        )}
                        {it.type === 'file' && it.fileId && (
                          <a
                            href={`/api/files/${it.fileId}?download=1`}
                            className="inline-flex items-center rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700 transition hover:bg-blue-100 active:scale-95"
                          >下载</a>
                        )}
                        {canManageShare && (
                          <button
                            onClick={() => deleteShare(it)}
                            className="inline-flex items-center rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-sm font-medium text-red-600 transition hover:bg-red-100 active:scale-95"
                          >删除</button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
            <div className="text-lg font-semibold text-slate-700 mb-3">备忘录</div>
            <div className="flex gap-2 mb-3">
              <input
                className="border border-slate-300 rounded-lg p-3 flex-1 text-lg"
                placeholder="输入备忘内容"
                value={memoText}
                onChange={e => setMemoText(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') addMemo() }}
              />
              <button onClick={addMemo} className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-lg">添加</button>
            </div>
            {memos.length > 0 ? (
              <ul className="space-y-2 max-h-48 overflow-auto">
                {memos.map(m => (
                  <li key={m.id} className="flex items-center justify-between gap-2 text-lg bg-slate-50 rounded-lg px-3 py-2">
                    <span className="break-words">{m.text}</span>
                    <button onClick={() => delMemo(m.id)} className="text-red-500 text-base shrink-0">删除</button>
                  </li>
                ))}
              </ul>
            ) : <div className="text-base text-slate-400">暂无备忘</div>}
          </div>
        </div>
      </div>
    </div>
  )
}