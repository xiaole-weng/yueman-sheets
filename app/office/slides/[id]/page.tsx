'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'

type El = {
  id: string
  x: number
  y: number
  w: number
  h: number
  text: string
  fontSize: number
  bold: boolean
  color: string
  align: 'left' | 'center' | 'right'
}
type Slide = { id: string; background: string; elements: El[] }

const STAGE_W = 960
const STAGE_H = 540

function uid(prefix: string) {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

function SlideView({ slide }: { slide: Slide }) {
  return (
    <div className="relative overflow-hidden" style={{ width: STAGE_W, height: STAGE_H, background: slide.background }}>
      {(slide.elements || []).map(el => (
        <div
          key={el.id}
          style={{
            position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h,
            fontSize: el.fontSize, fontWeight: el.bold ? 700 : 400, color: el.color,
            textAlign: el.align, whiteSpace: 'pre-wrap', lineHeight: 1.3,
            padding: 4, boxSizing: 'border-box', overflow: 'hidden',
          }}
        >
          {el.text}
        </div>
      ))}
    </div>
  )
}

export default function OfficeSlidesPage() {
  const params = useParams()
  const id = Number(params.id)

  const [doc, setDoc] = useState<any>(null)
  const [title, setTitle] = useState('')
  const [slides, setSlides] = useState<Slide[]>([])
  const [cur, setCur] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [needLogin, setNeedLogin] = useState(false)
  const [presenting, setPresenting] = useState(false)
  const [presentIndex, setPresentIndex] = useState(0)
  const [scale, setScale] = useState(1)
  const [presentScale, setPresentScale] = useState(1)

  const stageBoxRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<any>(null)
  const titleRef = useRef('')
  const slidesRef = useRef<Slide[]>([])
  const readyRef = useRef(false)
  const savingRef = useRef(false)
  const pendingRef = useRef(false)
  const dragRef = useRef<{ id: string; startX: number; startY: number; elX: number; elY: number } | null>(null)

  slidesRef.current = slides

  useEffect(() => {
    fetch(`/api/office/docs/${id}`)
      .then(async r => {
        if (r.status === 401) { setNeedLogin(true); return null }
        if (!r.ok) throw new Error(await r.text().catch(() => '加载失败'))
        return r.json()
      })
      .then((data: any) => {
        if (!data?.doc) return
        setDoc(data.doc)
        setTitle(data.doc.title)
        titleRef.current = data.doc.title
        const list: Slide[] = Array.isArray(data.doc.content?.slides) && data.doc.content.slides.length
          ? data.doc.content.slides
          : [{ id: 'slide_1', background: '#FFFFFF', elements: [] }]
        setSlides(list)
        slidesRef.current = list
        setStatus('已保存')
        setTimeout(() => { readyRef.current = true }, 0)
      })
      .catch(e => setStatus(String(e?.message || e)))
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [id])

  useEffect(() => {
    function resize() {
      const w = stageBoxRef.current?.clientWidth || 960
      setScale(Math.min(1, Math.max(0.3, (w - 24) / STAGE_W)))
      setPresentScale(Math.min((window.innerWidth * 0.92) / STAGE_W, (window.innerHeight * 0.82) / STAGE_H))
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [doc])

  useEffect(() => {
    if (!readyRef.current || !doc) return
    setStatus('未保存')
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(saveNow, 800)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slides])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        saveNow()
        return
      }
      const tag = (e.target as HTMLElement)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if (presenting) {
        if (e.key === 'ArrowRight' || e.key === ' ') setPresentIndex(i => Math.min(i + 1, slidesRef.current.length - 1))
        if (e.key === 'ArrowLeft') setPresentIndex(i => Math.max(i - 1, 0))
        if (e.key === 'Escape') setPresenting(false)
        return
      }
      if (typing) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault()
        removeElement(selectedId)
      }
      if (e.key === 'Escape') { setSelectedId(null); setEditingId(null) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenting, selectedId, doc])

  async function saveNow() {
    if (!doc || !readyRef.current) return
    if (savingRef.current) { pendingRef.current = true; return }
    savingRef.current = true
    setStatus('保存中…')
    try {
      const res = await fetch(`/api/office/docs/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: titleRef.current, content: { slides: slidesRef.current } }),
      })
      if (!res.ok) throw new Error('保存失败')
      const t = new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
      setStatus(`已保存 ${t}`)
    } catch {
      setStatus('保存失败，请重试')
    } finally {
      savingRef.current = false
      if (pendingRef.current) { pendingRef.current = false; saveNow() }
    }
  }

  function onTitle(v: string) {
    setTitle(v)
    titleRef.current = v
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(saveNow, 800)
  }

  function patchSlide(index: number, patch: Partial<Slide>) {
    setSlides(prev => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  }

  function updateEl(elId: string, patch: Partial<El>) {
    setSlides(prev => prev.map((s, i) => {
      if (i !== cur) return s
      return { ...s, elements: s.elements.map(el => (el.id === elId ? { ...el, ...patch } : el)) }
    }))
  }

  function removeElement(elId: string) {
    setSlides(prev => prev.map((s, i) => (i === cur ? { ...s, elements: s.elements.filter(el => el.id !== elId) } : s)))
    setSelectedId(null)
    setEditingId(null)
  }

  function addText() {
    const el: El = {
      id: uid('el'), x: 330, y: 230, w: 300, h: 72,
      text: '双击编辑文字', fontSize: 24, bold: false, color: '#1F2937', align: 'left',
    }
    patchSlide(cur, { elements: [...(slides[cur]?.elements || []), el] })
    setSelectedId(el.id)
    setEditingId(el.id)
  }

  function addSlide() {
    const list = [...slides, { id: uid('slide'), background: '#FFFFFF', elements: [] as El[] }]
    setSlides(list)
    setCur(list.length - 1)
    setSelectedId(null)
    setEditingId(null)
  }

  function duplicateSlide() {
    const s = slides[cur]
    if (!s) return
    const copy: Slide = {
      ...s,
      id: uid('slide'),
      elements: s.elements.map(el => ({ ...el, id: uid('el') })),
    }
    const list = [...slides.slice(0, cur + 1), copy, ...slides.slice(cur + 1)]
    setSlides(list)
    setCur(cur + 1)
    setSelectedId(null)
  }

  function deleteSlide() {
    if (slides.length <= 1) { alert('至少保留一页'); return }
    const list = slides.filter((_, i) => i !== cur)
    setSlides(list)
    setCur(Math.max(0, cur - 1))
    setSelectedId(null)
  }

  function onElPointerDown(e: React.PointerEvent, el: El) {
    if (editingId === el.id) return
    e.stopPropagation()
    setSelectedId(el.id)
    dragRef.current = { id: el.id, startX: e.clientX, startY: e.clientY, elX: el.x, elY: el.y }
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch {}
  }

  function onElPointerMove(e: React.PointerEvent) {
    const d = dragRef.current
    if (!d) return
    const el = slides[cur]?.elements.find(x => x.id === d.id)
    if (!el) return
    const dx = (e.clientX - d.startX) / scale
    const dy = (e.clientY - d.startY) / scale
    updateEl(d.id, {
      x: Math.round(Math.max(-el.w + 40, Math.min(STAGE_W - 40, d.elX + dx))),
      y: Math.round(Math.max(-40, Math.min(STAGE_H - 30, d.elY + dy))),
    })
  }

  function onElPointerUp() {
    dragRef.current = null
  }

  if (needLogin) {
    return (
      <div className="max-w-xl mx-auto mt-16 bg-white rounded-2xl border border-slate-200 p-10 text-center">
        <div className="text-lg font-semibold text-slate-800">请先登录</div>
        <Link href="/login" className="inline-block mt-4 px-4 py-2 rounded-lg bg-blue-600 text-white">去登录</Link>
      </div>
    )
  }

  if (!doc) return <div className="p-8 text-slate-500">{status || '加载中…'}</div>

  const slide = slides[cur] || { id: '', background: '#fff', elements: [] }
  const selected = slide.elements.find(el => el.id === selectedId) || null

  return (
    <div className="min-h-screen bg-slate-100 -m-4 flex flex-col">
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-3">
        <Link href="/office" className="text-slate-500 hover:text-blue-600 text-sm">← 工作台</Link>
        <span className="w-8 h-8 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center font-bold">P</span>
        <input
          value={title}
          onChange={e => onTitle(e.target.value)}
          className="flex-1 min-w-0 text-lg font-semibold text-slate-800 outline-none border-b border-transparent focus:border-orange-400 pb-0.5"
        />
        <span className="text-xs text-slate-400 shrink-0">{status}</span>
        <button onClick={saveNow} className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium">保存</button>
        <a href={`/api/office/docs/${id}/export`} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm">导出 HTML</a>
        <button onClick={() => { setPresentIndex(cur); setPresenting(true) }} className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium">放映</button>
      </div>

      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center gap-1">
        <button onClick={addText} className="px-3 h-8 rounded bg-slate-100 hover:bg-slate-200 text-sm">+ 文本框</button>
        <button onClick={addSlide} className="px-3 h-8 rounded bg-slate-100 hover:bg-slate-200 text-sm">+ 新页</button>
        <button onClick={duplicateSlide} className="px-3 h-8 rounded bg-slate-100 hover:bg-slate-200 text-sm">复制页</button>
        <button onClick={deleteSlide} className="px-3 h-8 rounded bg-slate-100 hover:bg-slate-200 text-sm text-red-600">删除页</button>
        <span className="w-px h-6 bg-slate-200 mx-1" />
        <label className="flex items-center gap-1 text-sm text-slate-600">
          背景
          <input
            type="color"
            value={slide.background || '#ffffff'}
            onChange={e => patchSlide(cur, { background: e.target.value })}
            className="w-6 h-6 p-0 border-0 bg-transparent"
          />
        </label>
        <span className="w-px h-6 bg-slate-200 mx-1" />
        {selected ? (
          <>
            <label className="flex items-center gap-1 text-sm text-slate-600">
              字号
              <input
                type="number"
                min={8}
                max={120}
                value={selected.fontSize}
                onChange={e => updateEl(selected.id, { fontSize: Math.max(8, Math.min(120, Number(e.target.value) || 24)) })}
                className="w-16 h-8 rounded border border-slate-300 px-2 text-sm"
              />
            </label>
            <button
              onClick={() => updateEl(selected.id, { bold: !selected.bold })}
              className={`w-8 h-8 rounded font-bold text-sm ${selected.bold ? 'bg-blue-600 text-white' : 'bg-slate-100 hover:bg-slate-200'}`}
            >
              B
            </button>
            <label className="flex items-center gap-1 text-sm text-slate-600">
              颜色
              <input
                type="color"
                value={selected.color || '#1f2937'}
                onChange={e => updateEl(selected.id, { color: e.target.value })}
                className="w-6 h-6 p-0 border-0 bg-transparent"
              />
            </label>
            {(['left', 'center', 'right'] as const).map(a => (
              <button
                key={a}
                onClick={() => updateEl(selected.id, { align: a })}
                className={`px-2 h-8 rounded text-sm ${selected.align === a ? 'bg-blue-600 text-white' : 'bg-slate-100 hover:bg-slate-200'}`}
              >
                {a === 'left' ? '左' : a === 'center' ? '中' : '右'}
              </button>
            ))}
            <button onClick={() => removeElement(selected.id)} className="px-2 h-8 rounded bg-red-50 text-red-600 text-sm hover:bg-red-100">删除元素</button>
          </>
        ) : (
          <span className="text-xs text-slate-400">选中画布中的文字可调整字号、颜色、对齐</span>
        )}
      </div>

      <div className="flex-1 min-h-0 flex">
        <aside className="w-48 shrink-0 bg-white border-r border-slate-200 overflow-auto p-2 space-y-2">
          {slides.map((s, i) => (
            <button
              key={s.id}
              onClick={() => { setCur(i); setSelectedId(null); setEditingId(null) }}
              className={`block w-full rounded border-2 overflow-hidden ${i === cur ? 'border-blue-500' : 'border-slate-200 hover:border-slate-300'}`}
              title={`第 ${i + 1} 页`}
            >
              <div className="relative w-full" style={{ aspectRatio: '16 / 9', background: s.background }}>
                <div
                  className="absolute left-0 top-0 origin-top-left pointer-events-none"
                  style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${176 / STAGE_W})` }}
                >
                  <SlideView slide={s} />
                </div>
                <span className="absolute left-1 top-1 text-[10px] px-1 rounded bg-black/40 text-white">{i + 1}</span>
              </div>
            </button>
          ))}
          <button onClick={addSlide} className="w-full h-9 rounded border border-dashed border-slate-300 text-slate-500 text-sm hover:bg-slate-50">
            + 新建幻灯片
          </button>
        </aside>

        <div ref={stageBoxRef} className="flex-1 min-w-0 overflow-auto p-4 flex items-start justify-center">
          <div
            className="relative bg-white shadow-lg shrink-0"
            style={{ width: STAGE_W * scale, height: STAGE_H * scale }}
            onPointerDown={() => { setSelectedId(null); setEditingId(null) }}
          >
            <div
              className="absolute left-0 top-0 origin-top-left"
              style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})`, background: slide.background }}
            >
              {slide.elements.map(el => (
                <div
                  key={el.id}
                  onPointerDown={e => onElPointerDown(e, el)}
                  onPointerMove={onElPointerMove}
                  onPointerUp={onElPointerUp}
                  onDoubleClick={() => { setSelectedId(el.id); setEditingId(el.id) }}
                  style={{
                    position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h,
                    fontSize: el.fontSize, fontWeight: el.bold ? 700 : 400, color: el.color,
                    textAlign: el.align, whiteSpace: 'pre-wrap', lineHeight: 1.3,
                    padding: 4, boxSizing: 'border-box', cursor: 'move',
                    outline: selectedId === el.id ? '2px solid #2563eb' : '1px dashed transparent',
                    background: editingId === el.id ? 'rgba(255,255,255,0.92)' : 'transparent',
                  }}
                >
                  {editingId === el.id ? (
                    <textarea
                      autoFocus
                      value={el.text}
                      onChange={e => updateEl(el.id, { text: e.target.value })}
                      onBlur={() => setEditingId(null)}
                      onPointerDown={e => e.stopPropagation()}
                      style={{
                        width: '100%', height: '100%', resize: 'none', border: 'none', outline: 'none',
                        background: 'transparent', font: 'inherit', color: 'inherit', textAlign: el.align,
                        lineHeight: 1.3, padding: 0,
                      }}
                    />
                  ) : (
                    el.text || '双击编辑文字'
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border-t border-slate-200 px-4 py-1.5 text-xs text-slate-400 flex justify-between">
        <span>第 {cur + 1} / {slides.length} 页 · 拖动移动文本框，双击编辑文字</span>
        <span>自动保存已开启</span>
      </div>

      {presenting && (
        <div className="fixed inset-0 z-50 bg-black flex items-center justify-center" onClick={() => setPresenting(false)}>
          <div
            className="relative bg-white shadow-2xl overflow-hidden"
            style={{ width: STAGE_W * presentScale, height: STAGE_H * presentScale }}
            onClick={e => e.stopPropagation()}
          >
            <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${presentScale})` }}>
              <SlideView slide={slides[presentIndex] || slide} />
            </div>
          </div>
          <button
            className="absolute right-6 top-6 text-white/80 hover:text-white text-3xl"
            onClick={e => { e.stopPropagation(); setPresenting(false) }}
            title="退出放映（Esc）"
          >
            ×
          </button>
          <button
            className="absolute left-4 top-1/2 -translate-y-1/2 text-white/70 hover:text-white text-5xl"
            onClick={e => { e.stopPropagation(); setPresentIndex(i => Math.max(0, i - 1)) }}
          >
            ‹
          </button>
          <button
            className="absolute right-4 top-1/2 -translate-y-1/2 text-white/70 hover:text-white text-5xl"
            onClick={e => { e.stopPropagation(); setPresentIndex(i => Math.min(slides.length - 1, i + 1)) }}
          >
            ›
          </button>
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white/70 text-sm">
            {presentIndex + 1} / {slides.length}
          </div>
        </div>
      )}
    </div>
  )
}
