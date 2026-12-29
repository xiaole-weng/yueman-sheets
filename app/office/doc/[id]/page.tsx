'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'

type DocData = { id: number; type: string; title: string; content: any; updatedAt: string }

export default function OfficeDocPage() {
  const params = useParams()
  const id = Number(params.id)

  const [doc, setDoc] = useState<DocData | null>(null)
  const [title, setTitle] = useState('')
  const [status, setStatus] = useState('')
  const [tab, setTab] = useState<'home' | 'insert'>('home')
  const [words, setWords] = useState(0)
  const [needLogin, setNeedLogin] = useState(false)

  const editorRef = useRef<HTMLDivElement>(null)
  const htmlRef = useRef('')
  const titleRef = useRef('')
  const timerRef = useRef<any>(null)
  const savingRef = useRef(false)
  const pendingRef = useRef(false)
  const rangeRef = useRef<Range | null>(null)

  useEffect(() => {
    fetch(`/api/office/docs/${id}`)
      .then(async r => {
        if (r.status === 401) { setNeedLogin(true); return null }
        if (!r.ok) throw new Error(await r.text().catch(() => '加载失败'))
        return r.json()
      })
      .then((data: any) => {
        if (!data?.doc) return
        const d: DocData = data.doc
        setDoc(d)
        setTitle(d.title)
        titleRef.current = d.title
        const html = d.content?.html || ''
        htmlRef.current = html
        if (editorRef.current) editorRef.current.innerHTML = html
        setStatus('已保存')
        setTimeout(() => countWords(), 0)
      })
      .catch(e => setStatus(String(e?.message || e)))
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    function onSelectionChange() {
      const sel = window.getSelection()
      if (!sel || !sel.rangeCount) return
      const node = sel.anchorNode
      if (node && editorRef.current?.contains(node)) {
        rangeRef.current = sel.getRangeAt(0).cloneRange()
      }
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        saveNow()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])

  function countWords() {
    const text = editorRef.current?.innerText || ''
    setWords(text.replace(/\s/g, '').length)
  }

  function syncEditor() {
    const html = editorRef.current?.innerHTML || ''
    htmlRef.current = html
    countWords()
    scheduleSave()
  }

  function scheduleSave() {
    setStatus('未保存')
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(saveNow, 900)
  }

  async function saveNow() {
    if (!doc) return
    if (savingRef.current) { pendingRef.current = true; return }
    savingRef.current = true
    setStatus('保存中…')
    try {
      const res = await fetch(`/api/office/docs/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: titleRef.current, content: { html: htmlRef.current } }),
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

  function restoreSelection() {
    editorRef.current?.focus()
    const sel = window.getSelection()
    if (rangeRef.current && sel) {
      sel.removeAllRanges()
      sel.addRange(rangeRef.current)
    }
  }

  function run(cmd: string, value?: string, css = false) {
    restoreSelection()
    if (css) document.execCommand('styleWithCSS', false, 'true')
    document.execCommand(cmd, false, value)
    editorRef.current?.focus()
    syncEditor()
  }

  function onTitle(v: string) {
    setTitle(v)
    titleRef.current = v
    scheduleSave()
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

  const btn = 'px-2.5 h-8 rounded hover:bg-slate-100 text-slate-700 text-sm border border-transparent'

  return (
    <div className="min-h-screen bg-slate-100 -m-4 flex flex-col">
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-3">
        <Link href="/office" className="text-slate-500 hover:text-blue-600 text-sm">← 工作台</Link>
        <span className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">W</span>
        <input
          value={title}
          onChange={e => onTitle(e.target.value)}
          className="flex-1 min-w-0 text-lg font-semibold text-slate-800 outline-none border-b border-transparent focus:border-blue-400 pb-0.5"
        />
        <span className="text-xs text-slate-400 shrink-0">{status}</span>
        <button onClick={saveNow} className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium">保存</button>
        <a href={`/api/office/docs/${id}/export`} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm">导出 Word</a>
      </div>

      <div className="bg-white border-b border-slate-200">
        <div className="flex items-center gap-4 px-4 pt-2 text-sm">
          <button
            onClick={() => setTab('home')}
            className={`pb-1.5 border-b-2 ${tab === 'home' ? 'border-blue-600 text-blue-700 font-medium' : 'border-transparent text-slate-500'}`}
          >
            开始
          </button>
          <button
            onClick={() => setTab('insert')}
            className={`pb-1.5 border-b-2 ${tab === 'insert' ? 'border-blue-600 text-blue-700 font-medium' : 'border-transparent text-slate-500'}`}
          >
            插入
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1 px-4 py-2">
          {tab === 'home' ? (
            <>
              <button className={btn} title="撤销" onClick={() => run('undo')}>↶</button>
              <button className={btn} title="重做" onClick={() => run('redo')}>↷</button>
              <span className="w-px h-6 bg-slate-200 mx-1" />
              <select
                className="h-8 rounded border border-slate-300 text-sm px-1"
                defaultValue="p"
                onChange={e => run('formatBlock', e.target.value)}
              >
                <option value="p">正文</option>
                <option value="h1">标题 1</option>
                <option value="h2">标题 2</option>
                <option value="h3">标题 3</option>
                <option value="blockquote">引用</option>
              </select>
              <select
                className="h-8 rounded border border-slate-300 text-sm px-1"
                defaultValue="3"
                onChange={e => run('fontSize', e.target.value)}
              >
                <option value="2">小</option>
                <option value="3">常规</option>
                <option value="4">中</option>
                <option value="5">大</option>
                <option value="6">特大</option>
              </select>
              <span className="w-px h-6 bg-slate-200 mx-1" />
              <button className={`${btn} font-bold`} title="加粗" onClick={() => run('bold')}>B</button>
              <button className={`${btn} italic`} title="倾斜" onClick={() => run('italic')}>I</button>
              <button className={`${btn} underline`} title="下划线" onClick={() => run('underline')}>U</button>
              <button className={`${btn} line-through`} title="删除线" onClick={() => run('strikeThrough')}>S</button>
              <label className="flex items-center gap-1 text-sm text-slate-600 px-1.5" title="字体颜色">
                A
                <input type="color" defaultValue="#C00000" onChange={e => run('foreColor', e.target.value, true)} className="w-5 h-5 p-0 border-0 bg-transparent" />
              </label>
              <label className="flex items-center gap-1 text-sm text-slate-600 px-1.5" title="高亮">
                ▮
                <input type="color" defaultValue="#FFFF00" onChange={e => run('hiliteColor', e.target.value, true)} className="w-5 h-5 p-0 border-0 bg-transparent" />
              </label>
              <span className="w-px h-6 bg-slate-200 mx-1" />
              <button className={btn} title="左对齐" onClick={() => run('justifyLeft')}>左</button>
              <button className={btn} title="居中" onClick={() => run('justifyCenter')}>中</button>
              <button className={btn} title="右对齐" onClick={() => run('justifyRight')}>右</button>
              <button className={btn} title="两端对齐" onClick={() => run('justifyFull')}>两端</button>
              <span className="w-px h-6 bg-slate-200 mx-1" />
              <button className={btn} title="无序列表" onClick={() => run('insertUnorderedList')}>• 列表</button>
              <button className={btn} title="有序列表" onClick={() => run('insertOrderedList')}>1. 列表</button>
              <button className={btn} title="清除格式" onClick={() => { run('removeFormat'); run('formatBlock', 'p') }}>清除格式</button>
            </>
          ) : (
            <>
              <button
                className={btn}
                onClick={() => {
                  const url = prompt('链接地址（https://…）')
                  if (url) run('createLink', url)
                }}
              >
                链接
              </button>
              <button
                className={btn}
                onClick={() => {
                  const url = prompt('图片地址（https://…）')
                  if (url) run('insertImage', url)
                }}
              >
                图片
              </button>
              <button
                className={btn}
                onClick={() => {
                  const cell = '<td style="border:1px solid #999;padding:6px 10px">&nbsp;</td>'
                  const row = '<tr>' + cell.repeat(3) + '</tr>'
                  run('insertHTML', '<table style="border-collapse:collapse;width:100%">' + row.repeat(3) + '</table><p><br></p>')
                }}
              >
                表格
              </button>
              <button className={btn} onClick={() => run('insertHorizontalRule')}>分隔线</button>
              <button className={btn} onClick={() => run('insertText', new Date().toLocaleDateString('zh-CN'))}>日期</button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto py-6">
        <div className="mx-auto bg-white shadow-md" style={{ width: 794, minHeight: 1123 }}>
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={syncEditor}
            onBlur={rememberRange}
            className="outline-none px-20 py-16 text-slate-800 leading-8 text-base"
            style={{ minHeight: 1123, fontFamily: '"Microsoft YaHei", "PingFang SC", serif' }}
          />
        </div>
        <div className="mx-auto mt-3 text-xs text-slate-400 flex justify-between" style={{ width: 794 }}>
          <span>共 {words} 字</span>
          <span>自动保存已开启</span>
        </div>
      </div>
    </div>
  )

  function rememberRange() {
    const sel = window.getSelection()
    if (sel && sel.rangeCount) rangeRef.current = sel.getRangeAt(0).cloneRange()
  }
}
