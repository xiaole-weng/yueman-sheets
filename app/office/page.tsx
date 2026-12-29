'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

type DocItem = {
  id: number
  type: 'doc' | 'sheet' | 'slides'
  title: string
  updatedAt: string
  createdAt: string
}

const TYPE_META = {
  doc: { label: '文字', desc: '文档排版 · 富文本编辑', color: 'from-blue-600 to-blue-500', badge: 'bg-blue-100 text-blue-700', initial: 'W' },
  sheet: { label: '表格', desc: '数据录入 · 合并筛选', color: 'from-emerald-600 to-emerald-500', badge: 'bg-emerald-100 text-emerald-700', initial: 'S' },
  slides: { label: '演示', desc: '幻灯片 · 放映预览', color: 'from-orange-600 to-orange-500', badge: 'bg-orange-100 text-orange-700', initial: 'P' },
} as const

function fmt(t: string) {
  if (!t) return ''
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

export default function OfficeHomePage() {
  const router = useRouter()
  const [docs, setDocs] = useState<DocItem[]>([])
  const [loading, setLoading] = useState(true)
  const [needLogin, setNeedLogin] = useState(false)
  const [creating, setCreating] = useState('')

  async function load() {
    setLoading(true)
    try {
      const res = await fetch('/api/office/docs')
      if (res.status === 401) { setNeedLogin(true); return }
      const data: any = await res.json().catch(() => ({}))
      setDocs(Array.isArray(data?.docs) ? data.docs : [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function create(type: 'doc' | 'sheet' | 'slides') {
    setCreating(type)
    try {
      const res = await fetch('/api/office/docs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      })
      if (res.status === 401) { setNeedLogin(true); return }
      if (!res.ok) {
        alert('新建失败：' + (await res.text().catch(() => '')))
        return
      }
      const data: any = await res.json().catch(() => ({}))
      if (data?.doc?.id) router.push(`/office/${type}/${data.doc.id}`)
    } finally {
      setCreating('')
    }
  }

  async function remove(id: number, title: string) {
    if (!confirm(`确定删除「${title}」？`)) return
    const res = await fetch(`/api/office/docs/${id}`, { method: 'DELETE' })
    if (!res.ok) {
      alert('删除失败：' + (await res.text().catch(() => '')))
      return
    }
    setDocs(list => list.filter(d => d.id !== id))
  }

  if (needLogin) {
    return (
      <div className="max-w-xl mx-auto mt-16 bg-white rounded-2xl border border-slate-200 shadow-sm p-10 text-center">
        <div className="text-xl font-semibold text-slate-800">请先登录后使用在线办公</div>
        <Link href="/login" className="inline-block mt-5 px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium">
          去登录
        </Link>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="rounded-2xl bg-gradient-to-r from-blue-900 via-blue-800 to-blue-600 text-white px-6 py-6 shadow-sm">
        <div className="text-2xl font-bold tracking-wide">月满办公 · WPS 风格在线办公套件</div>
        <div className="mt-1 text-blue-100 text-sm">文字、表格、演示三合一，浏览器内新建、编辑、自动保存</div>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        {(Object.keys(TYPE_META) as Array<keyof typeof TYPE_META>).map(type => {
          const meta = TYPE_META[type]
          return (
            <button
              key={type}
              onClick={() => create(type)}
              disabled={!!creating}
              className="group bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition p-5 text-left disabled:opacity-60"
            >
              <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${meta.color} text-white flex items-center justify-center text-2xl font-bold`}>
                {meta.initial}
              </div>
              <div className="mt-4 text-lg font-semibold text-slate-800">新建{meta.label}文档</div>
              <div className="mt-1 text-sm text-slate-500">{meta.desc}</div>
              <div className="mt-4 text-sm font-medium text-blue-600 group-hover:underline">
                {creating === type ? '创建中…' : '立即创建 →'}
              </div>
            </button>
          )
        })}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="text-lg font-semibold text-slate-800">最近文档</div>
          <button onClick={load} className="text-sm text-slate-500 hover:text-blue-600">刷新</button>
        </div>

        {loading ? (
          <div className="p-10 text-center text-slate-500">加载中…</div>
        ) : docs.length === 0 ? (
          <div className="p-10 text-center text-slate-500">还没有文档，点击上方卡片新建一个</div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {docs.map(d => {
              const meta = TYPE_META[d.type] || TYPE_META.doc
              return (
                <li key={d.id} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
                  <span className={`w-10 h-10 rounded-lg flex items-center justify-center font-bold ${meta.badge}`}>
                    {meta.initial}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/office/${d.type}/${d.id}`} className="block font-medium text-slate-800 truncate hover:text-blue-600">
                      {d.title}
                    </Link>
                    <div className="text-xs text-slate-400 mt-0.5">{meta.label} · 更新于 {fmt(d.updatedAt)}</div>
                  </div>
                  <Link href={`/office/${d.type}/${d.id}`} className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium">
                    打开
                  </Link>
                  <a href={`/api/office/docs/${d.id}/export`} className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700">
                    下载
                  </a>
                  <button onClick={() => remove(d.id, d.title)} className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-medium text-red-600">
                    删除
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="text-xs text-slate-400">
        提示：表格文档的编辑能力与「文件」中的 Excel 一致；已有的 Excel 文件仍可在
        <Link href="/files" className="text-blue-500 hover:underline mx-1">文件</Link>
        中打开。
      </div>
    </div>
  )
}
