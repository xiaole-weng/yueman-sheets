'use client'
import { useEffect, useState } from 'react'
import ChineseCalendar from '@/components/ChineseCalendar'

type Memo = { id: string; text: string; createdAt: number }
const MEMO_KEY = 'yueman_memos_home_v1'

type AnnInfo = {
  announcement: { id: number; content: string; createdAt: string } | null
  acks: Array<{ username: string; ackAt: string }>
  total: number
}

export default function HomePage() {
  const [dateStr, setDateStr] = useState('')
  const [timeStr, setTimeStr] = useState('')
  const [items, setItems] = useState<any[]>([])
  const [role, setRole] = useState('')
  const [memos, setMemos] = useState<Memo[]>([])
  const [memoText, setMemoText] = useState('')
  const [online, setOnline] = useState<Array<{ userId: number; username: string; role: string }>>([])
  const [annText, setAnnText] = useState('')
  const [publishing, setPublishing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [annInfo, setAnnInfo] = useState<AnnInfo>({ announcement: null, acks: [], total: 0 })

  const isAdmin = role === 'admin' || role === 'super_admin'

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
      .then((d: any) => setRole(String(d?.user?.role || '')))
      .catch(() => {})
    try {
      const raw = localStorage.getItem(MEMO_KEY)
      if (raw) setMemos(JSON.parse(raw))
    } catch {}
  }, [])

  // 在线用户只给管理员/超级管理员看：只显示有心跳的用户，超级管理员不显示，不在线的不显示
  useEffect(() => {
    if (!isAdmin) return
    let alive = true
    async function loadOnline() {
      try {
        const res = await fetch('/api/online', { cache: 'no-store' })
        if (!res.ok) return
        const data: any = await res.json()
        if (!alive) return
        const list = Array.isArray(data?.users) ? data.users : []
        const seen = new Set<number>()
        setOnline(list.filter((u: any) => {
          if (!u || u.role === 'super_admin' || seen.has(u.userId)) return false
          seen.add(u.userId)
          return true
        }).map((u: any) => ({ userId: u.userId, username: u.username, role: u.role })))
      } catch {}
    }
    void loadOnline()
    const timer = setInterval(loadOnline, 10000)
    return () => { alive = false; clearInterval(timer) }
  }, [isAdmin])

  // 管理员：当前公告以及已经点“确定”的用户名名单
  useEffect(() => {
    if (!isAdmin) return
    let alive = true
    async function loadAnn() {
      try {
        const res = await fetch('/api/announcements', { cache: 'no-store' })
        if (!res.ok) return
        const data: any = await res.json()
        if (!alive) return
        setAnnInfo({
          announcement: data?.announcement || null,
          acks: Array.isArray(data?.acks) ? data.acks : [],
          total: Number(data?.total) || 0,
        })
      } catch {}
    }
    void loadAnn()
    const timer = setInterval(loadAnn, 15000)
    return () => { alive = false; clearInterval(timer) }
  }, [isAdmin])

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

  async function publishAnnouncement() {
    const content = annText.trim()
    if (!content || publishing) return
    setPublishing(true)
    try {
      const res = await fetch('/api/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      })
      const data: any = await res.json().catch(() => ({}))
      if (!res.ok) {
        alert(data?.error || '发布公告失败')
        return
      }
      setAnnText('')
      setAnnInfo({ announcement: data?.announcement || null, acks: [], total: annInfo.total })
    } catch {
      alert('发布公告失败，请重试')
    } finally {
      setPublishing(false)
    }
  }

  async function deleteAnnouncement() {
    const id = annInfo.announcement?.id
    if (!id || deleting) return
    if (!confirm('确定删除这条公告？删除后所有用户都不再看到。')) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/announcements?id=${id}`, { method: 'DELETE' })
      const data: any = await res.json().catch(() => ({}))
      if (!res.ok) {
        alert(data?.error || '删除公告失败')
        return
      }
      setAnnInfo({ announcement: null, acks: [], total: annInfo.total })
    } catch {
      alert('删除公告失败，请重试')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="max-w-6xl mx-auto p-4">
      {/* 在线用户：置顶，只有管理员/超级管理员可见 */}
      {isAdmin && (
        <div className="mb-4 bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <div className="text-lg font-semibold text-slate-700 mb-2 flex items-center gap-2">
            在线用户
            <span className="rounded-full bg-green-50 px-2 py-0.5 text-sm font-medium text-green-700">{online.length}</span>
          </div>
          {online.length === 0 ? (
            <div className="text-base text-slate-400">暂无在线用户</div>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {online.map(u => (
                <li key={u.userId} className="inline-flex items-center gap-1.5 rounded-full border border-green-200 bg-green-50 px-3 py-1 text-sm font-medium text-green-800">
                  <span className="h-2 w-2 rounded-full bg-green-500" />
                  {u.username}
                  {u.role === 'admin' && <span className="text-xs text-green-600">管理员</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4 items-start">
        <div>
          <ChineseCalendar />
        </div>

        <div className="space-y-4">
          {isAdmin && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
              <div className="text-lg font-semibold text-slate-700 mb-2">发公告</div>
              <textarea
                value={annText}
                onChange={e => setAnnText(e.target.value)}
                placeholder="输入公告内容，发布后所有用户页面中间都会弹出，只有点“确定”才消失"
                className="w-full min-h-[88px] rounded-lg border border-slate-300 p-3 text-base outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">发布新公告后，旧的公告自动停止显示</span>
                <button
                  onClick={publishAnnouncement}
                  disabled={publishing || !annText.trim()}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-base font-semibold text-white transition hover:bg-blue-700 active:scale-95 disabled:opacity-50"
                >发布公告</button>
              </div>

              <div className="mt-3 border-t border-slate-100 pt-3">
                {annInfo.announcement ? (
                  <>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div className="text-sm text-slate-500">
                        当前公告 · {new Date(annInfo.announcement.createdAt).toLocaleString('zh-CN', { hour12: false })}
                      </div>
                      <button
                        onClick={deleteAnnouncement}
                        disabled={deleting}
                        className="inline-flex items-center rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-sm font-medium text-red-600 transition hover:bg-red-100 active:scale-95 disabled:opacity-50"
                      >删除公告</button>
                    </div>
                    <div className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-base text-slate-800">{annInfo.announcement.content}</div>
                    <div className="mt-2 text-sm font-medium text-slate-600">
                      已点确定：{annInfo.acks.length}
                      {annInfo.total > 0 && <span className="text-slate-400"> / 共 {annInfo.total} 人</span>}
                    </div>
                    {annInfo.acks.length === 0 ? (
                      <div className="text-sm text-slate-400 mt-1">还没有人确认</div>
                    ) : (
                      <ul className="mt-1 flex flex-wrap gap-1.5">
                        {annInfo.acks.map(a => (
                          <li key={`${a.username}-${a.ackAt}`} className="rounded-md bg-blue-50 px-2 py-0.5 text-sm text-blue-700">{a.username}</li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <div className="text-sm text-slate-400">当前没有进行中的公告</div>
                )}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 h-80 flex flex-col">
            {/* 时间放到共享顶部 */}
            <div className="mb-2 shrink-0 flex items-baseline gap-3">
              <span className="text-2xl font-bold text-blue-700 tabular-nums" suppressHydrationWarning>{timeStr}</span>
              <span className="text-sm text-slate-500" suppressHydrationWarning>{dateStr}</span>
            </div>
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
                        {isAdmin && (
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
