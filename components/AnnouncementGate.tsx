'use client'
import { useEffect, useState } from 'react'

type Ann = { id: number; content: string; createdAt: string }

// 全站公告弹窗：管理员发布后所有用户页面中间弹出，只有点“确定”才消失，确认过后不再弹出。
// 超级管理员本人不显示公告提示。
export default function AnnouncementGate({ role }: { role: string }) {
  const [ann, setAnn] = useState<Ann | null>(null)
  const [acked, setAcked] = useState(true)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (role === 'super_admin') return
    let alive = true
    async function load() {
      try {
        const res = await fetch('/api/announcements', { cache: 'no-store' })
        if (!res.ok) return
        const data: any = await res.json()
        if (!alive) return
        setAnn(data?.announcement || null)
        setAcked(Boolean(data?.acked))
      } catch {}
    }
    void load()
    const timer = setInterval(load, 15000)
    return () => { alive = false; clearInterval(timer) }
  }, [role])

  async function confirm() {
    if (!ann || confirming) return
    setConfirming(true)
    try {
      await fetch('/api/announcements/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ann.id }),
      })
    } catch {}
    setConfirming(false)
    // 只有点了确定才关闭，并把这条公告标记为已确认（服务端也会记录用户名）
    setAcked(true)
  }

  if (role === 'super_admin' || !ann || acked) return null

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/45 p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl" role="dialog" aria-modal="true">
        <div className="bg-gradient-to-r from-blue-700 to-blue-500 px-5 py-3 text-lg font-bold text-white">公告</div>
        <div className="max-h-[60vh] overflow-auto whitespace-pre-wrap px-5 py-4 text-[16px] leading-7 text-slate-800">{ann.content}</div>
        <div className="flex items-center justify-end border-t border-slate-100 px-5 py-3">
          <button
            onClick={confirm}
            disabled={confirming}
            className="rounded-lg bg-blue-600 px-6 py-2 text-base font-semibold text-white transition hover:bg-blue-700 active:scale-95 disabled:opacity-60"
          >确定</button>
        </div>
      </div>
    </div>
  )
}
