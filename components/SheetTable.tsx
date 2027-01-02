'use client'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import WorkbookStats from './WorkbookStats'

type Col = { key: string; label: string; width?: number }
type Row = { id: number; rowIndex: number; data: Record<string, any>; version: number; _blank?: boolean; _temp?: boolean; _renderKey?: number }
type UndoItem = { rows: Row[]; historyId?: number }
type FilterState = {
  query: string
  filters: Record<string, Set<string>>
  filterQuery: Record<string, string>
  colorBg: Set<string>
  colorFont: Set<string>
  colorCol: string | null
  condText: string
  condMode: 'contains' | 'eq' | 'neq' | 'gt' | 'lt'
  showYear: boolean
  yearCols: Record<string, boolean>
  sortCol: string | null
  sortDir: 'asc' | 'desc'
  scrollTop: number
}
type RangeSel = { rowA: number; rowB: number; colA: number; colB: number }

const ROW_H = 34
const BLANK_COUNT = 20
// 正在录入的空白行先以“临时行”进入列表：id 固定不变，输入过程中行不会重建，
// 也不会因为行号变化把内容写到别的行；提交后再用真实行替换它
let TEMP_ROW_SEQ = 1_000_000_000
function nextTempRowId() {
  TEMP_ROW_SEQ += 1
  return -TEMP_ROW_SEQ
}
const COLOR_PALETTE = [
  '#FFFFFF','#C00000','#FF0000','#FFC000','#FFFF00','#92D050',
  '#00B050','#00B0F0','#0070C0','#002060','#7030A0','#000000',
]
const STATUS_EMOJIS = new Set(['✅', '❌', '🟢'])

const rowsCache = new Map<number, Row[]>()
const filterCache = new Map<number, FilterState>()
const undoCache = new Map<number, UndoItem[]>()
const redoCache = new Map<number, UndoItem[]>()
const colsCache = new Map<number, Col[]>()
// 每个工作表“已经应用过的视图时间戳”，跨标签切换（组件重新挂载）保留：
// 否则切回来时会把服务端里上一次的查找/筛选再应用一遍，刚输入的新查找词会被回弹成上一次的内容
const viewStampCache = new Map<number, number>()

function isEditableTarget() {
  const el = document.activeElement as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

function normalizeCols(input: any[]): Col[] {
  return (input || []).map((c: any) => ({
    key: c.key,
    label: c.label ?? c.title ?? c.key,
    width: c.width,
  }))
}

function saveColsCache(sheetId: number, cols: Col[]) {
  colsCache.set(sheetId, cols)
  try {
    const obj: any = {}
    colsCache.forEach((v, k) => { obj[k] = v })
    sessionStorage.setItem('sheet_cols_cache', JSON.stringify(obj))
  } catch {}
}

function loadColsCache(sheetId: number): Col[] | undefined {
  if (colsCache.has(sheetId)) return colsCache.get(sheetId)
  try {
    const raw = sessionStorage.getItem('sheet_cols_cache')
    if (!raw) return undefined
    const obj = JSON.parse(raw)
    const item = obj?.[String(sheetId)]
    if (!item) return undefined
    const list = normalizeCols(item)
    colsCache.set(sheetId, list)
    return list
  } catch { return undefined }
}

function parseDate(v: string) {
  // 支持 2026/12/28、2026-12-28、2026年12月28日，以及只写月日 12/28、12-28、12月28日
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

// 只写月日时补全当前年份，保证以后按年/月筛选不会串年
function normalizeDateInput(value: any): any {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (!/^\s*\d{1,2}\s*[\/\-月.\s]\s*\d{1,2}\s*日?\s*$/.test(text)) return value
  const p = parseDate(text)
  if (!p || p.d == null) return value
  return `${p.y}/${String(p.mo).padStart(2, '0')}/${String(p.d).padStart(2, '0')}`
}

function normDateStr(v: string): string {
  const p = parseDate(v)
  if (!p) return v
  const y = p.y
  const mo = String(p.mo).padStart(2, '0')
  const d = String(p.d ?? 1).padStart(2, '0')
  return `${y}/${mo}/${d}`
}

function dateSortKey(v: any): number {
  const p = parseDate(String(v ?? ''))
  if (!p) return Number.MAX_SAFE_INTEGER
  return p.y * 10000 + p.mo * 100 + (p.d ?? 1)
}

function parseClipboardText(text: string): string[][] {
  const rows = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  // 只去掉首尾的空行，中间的空行必须保留，否则整块粘贴时后面的内容会整体上移、写到别的行
  while (rows.length && rows[0].trim() === '') rows.shift()
  while (rows.length && rows[rows.length - 1].trim() === '') rows.pop()
  return rows.map(r => r.split('\t'))
}

function dedupeRows(list: Row[]): Row[] {
  const seen = new Set<number>()
  const out: Row[] = []
  for (const r of list) {
    if (seen.has(r.id)) continue
    seen.add(r.id)
    out.push(r)
  }
  return out
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

function toNum(v: any): number | null {
  if (v === null || v === undefined) return null
  const s = String(v).replace(/,/g, '').trim()
  if (s === '' || STATUS_EMOJIS.has(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function normColor(c: any): string {
  const s = String(c ?? '').trim().toLowerCase()
  if (s === '' || s === 'white' || s === '#fff' || s === '#ffffff' || s === 'transparent') return '__none__'
  return s.toUpperCase()
}

// 年份显示按工作表长期保存，重新打开文件后仍然生效
const YEAR_COLS_KEY = 'sheet_year_cols_v1'

function loadYearCols(sheetId: number): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(YEAR_COLS_KEY)
    if (!raw) return {}
    const item = JSON.parse(raw)?.[String(sheetId)]
    return item && typeof item === 'object' ? item : {}
  } catch { return {} }
}

function saveYearCols(sheetId: number, value: Record<string, boolean>) {
  try {
    const raw = localStorage.getItem(YEAR_COLS_KEY)
    const obj = raw ? JSON.parse(raw) : {}
    obj[String(sheetId)] = value
    localStorage.setItem(YEAR_COLS_KEY, JSON.stringify(obj))
  } catch {}
}

function saveFilterCache(sheetId: number, state: FilterState) {
  filterCache.set(sheetId, state)
  try {
    const obj: any = {}
    filterCache.forEach((v, k) => {
      obj[k] = {
        query: v.query,
        filters: Object.fromEntries(Object.entries(v.filters).map(([ck, set]) => [ck, Array.from(set)])),
        filterQuery: v.filterQuery,
        colorBg: Array.from(v.colorBg),
        colorFont: Array.from(v.colorFont),
        colorCol: v.colorCol,
        condText: v.condText,
        condMode: v.condMode,
        showYear: v.showYear,
        yearCols: v.yearCols,
        sortCol: v.sortCol,
        sortDir: v.sortDir,
        scrollTop: v.scrollTop,
      }
    })
    sessionStorage.setItem('sheet_filter_cache', JSON.stringify(obj))
  } catch {}
}

function loadFilterCacheFromSession(sheetId: number): FilterState | undefined {
  if (filterCache.has(sheetId)) return filterCache.get(sheetId)
  try {
    const raw = sessionStorage.getItem('sheet_filter_cache')
    if (!raw) return undefined
    const obj = JSON.parse(raw)
    const item = obj?.[String(sheetId)]
    if (!item) return undefined
    const filters: Record<string, Set<string>> = {}
    Object.entries(item.filters || {}).forEach(([k, arr]: any) => {
      filters[k] = new Set(arr || [])
    })
    const state: FilterState = {
      query: item.query || '',
      filters,
      filterQuery: item.filterQuery && typeof item.filterQuery === 'object' ? item.filterQuery : {},
      colorBg: new Set(Array.isArray(item.colorBg) ? item.colorBg : []),
      colorFont: new Set(Array.isArray(item.colorFont) ? item.colorFont : []),
      colorCol: item.colorCol || null,
      condText: item.condText || '',
      condMode: item.condMode || 'contains',
      showYear: Boolean(item.showYear),
      yearCols: item.yearCols && typeof item.yearCols === 'object' ? item.yearCols : {},
      sortCol: item.sortCol || null,
      sortDir: item.sortDir === 'desc' ? 'desc' : 'asc',
      scrollTop: Number(item.scrollTop) || 0,
    }
    filterCache.set(sheetId, state)
    return state
  } catch { return undefined }
}

function saveUndoRedoToSession(sheetId: number, undo: UndoItem[], redo: UndoItem[]) {
  undoCache.set(sheetId, undo)
  redoCache.set(sheetId, redo)
  setTimeout(() => {
    try {
      // 有历史 ID 的操作直接引用服务端差异，不再把整表快照写入 sessionStorage
      const compact = (items: UndoItem[]) => items.map(item => item.historyId ? { rows: [], historyId: item.historyId } : item)
      sessionStorage.setItem(`undo_${sheetId}`, JSON.stringify(compact(undo)))
      sessionStorage.setItem(`redo_${sheetId}`, JSON.stringify(compact(redo)))
    } catch {}
  }, 0)
}

function loadUndoRedoFromSession(sheetId: number): { undo: UndoItem[]; redo: UndoItem[] } {
  try {
    const u = JSON.parse(sessionStorage.getItem(`undo_${sheetId}`) || '[]')
    const r = JSON.parse(sessionStorage.getItem(`redo_${sheetId}`) || '[]')
    const undo = Array.isArray(u) ? u : []
    const redo = Array.isArray(r) ? r : []
    if (undo.length) undoCache.set(sheetId, undo)
    if (redo.length) redoCache.set(sheetId, redo)
    return { undo, redo }
  } catch { return { undo: [], redo: [] } }
}

function viewSignature(v: {
  query: string
  filters: Record<string, Set<string>>
  filterQuery: Record<string, string>
  colorBg: Set<string>
  colorFont: Set<string>
  colorCol: string | null
  condText: string
  condMode: string
  showYear: boolean
  yearCols: Record<string, boolean>
  sortCol: string | null
  sortDir: string
}) {
  return JSON.stringify({
    q: v.query,
    f: Object.keys(v.filters).sort().map(k => [k, Array.from(v.filters[k] || []).sort()]),
    fq: Object.keys(v.filterQuery).sort().map(k => [k, v.filterQuery[k]]).filter(([, value]) => value),
    bg: Array.from(v.colorBg).sort(),
    ft: Array.from(v.colorFont).sort(),
    cc: v.colorCol,
    ct: v.condText,
    cm: v.condMode,
    sy: v.showYear,
    yc: Object.keys(v.yearCols).sort().map(k => [k, v.yearCols[k]]),
    sc: v.sortCol,
    sd: v.sortDir,
  })
}

function payloadSignature(p: any) {
  const filters: Record<string, Set<string>> = {}
  Object.entries(p?.filters || {}).forEach(([k, arr]: any) => {
    filters[k] = new Set((Array.isArray(arr) ? arr : []).map((x: any) => String(x)))
  })
  return viewSignature({
    query: String(p?.query || ''),
    filters,
    filterQuery: p?.filterQuery && typeof p.filterQuery === 'object' ? p.filterQuery : {},
    colorBg: new Set(Array.isArray(p?.colorBg) ? p.colorBg : []),
    colorFont: new Set(Array.isArray(p?.colorFont) ? p.colorFont : []),
    colorCol: p?.colorCol || null,
    condText: String(p?.condText || ''),
    condMode: p?.condMode || 'contains',
    showYear: Boolean(p?.showYear),
    yearCols: p?.yearCols && typeof p.yearCols === 'object' ? p.yearCols : {},
    sortCol: p?.sortCol || null,
    sortDir: p?.sortDir === 'desc' ? 'desc' : 'asc',
  })
}

export function SheetTable({
  sheetId, columns, conditions, readOnly, mode = 'sheet', pageId, tabsSlot, userSlot,
}: {
  sheetId: number
  columns: Col[]
  conditions: any[]
  readOnly: boolean
  mode?: 'sheet' | 'page'
  pageId?: number
  tabsSlot?: ReactNode
  // 顶部的当前登录用户信息，与“正在查看”放在同一行
  userSlot?: ReactNode
}) {
  const isPage = mode === 'page'
  const initialFilter = loadFilterCacheFromSession(sheetId)
  const [cols, setCols] = useState<Col[]>(() => loadColsCache(sheetId) || normalizeCols(columns))
  const [rows, setRows] = useState<Row[]>(() => rowsCache.get(sheetId) || [])
  // 新录入的行在筛选状态下也临时显示
  const [pinnedIds, setPinnedIds] = useState<Set<number>>(new Set())
  // 这份“优先显示”登记只属于登记时的那个查找关键字；关键字一变立即失效（同步判断，避免先闪一帧）
  const pinsQueryRef = useRef('')
  // 空白行录入的内容先本地渲染，等服务端建行返回后再切换到真实行，避免回车后单元格瞬间空白（闪烁）
  const [pendingBlank, setPendingBlank] = useState<Record<number, Record<string, any>>>({})
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState(initialFilter?.query || '')
  // 查找内容一变，之前“临时保留显示”的行（例如上一次查找时粘贴过的行）立即作废：
  // 否则上一次粘贴的行会混进这一次的查找结果里，出现跟当前名字不匹配的行
  useEffect(() => { setPinnedIds(prev => (prev.size ? new Set<number>() : prev)) }, [query])
  const [showYear, setShowYear] = useState(initialFilter?.showYear || false)
  const [yearCols, setYearCols] = useState<Record<string, boolean>>(() => ({ ...loadYearCols(sheetId), ...(initialFilter?.yearCols || {}) }))
  const [filterQuery, setFilterQuery] = useState<Record<string, string>>(initialFilter?.filterQuery || {})
  const [filters, setFilters] = useState<Record<string, Set<string>>>(initialFilter?.filters || {})
  const [colorBg, setColorBg] = useState<Set<string>>(initialFilter?.colorBg || new Set())
  const [colorFont, setColorFont] = useState<Set<string>>(initialFilter?.colorFont || new Set())
  const [openCol, setOpenCol] = useState<string | null>(null)
  const [colorCol, setColorCol] = useState<string | null>(initialFilter?.colorCol || null)
  const [tab, setTab] = useState<'values' | 'color' | 'cond'>('values')
  const [searchFilter, setSearchFilter] = useState('')
  const [condText, setCondText] = useState(initialFilter?.condText || '')
  const [condMode, setCondMode] = useState<'contains' | 'eq' | 'neq' | 'gt' | 'lt'>(initialFilter?.condMode || 'contains')
  const [scrollTop, setScrollTop] = useState(initialFilter?.scrollTop || 0)
  const [viewH, setViewH] = useState(600)
  const [selectedRow, setSelectedRow] = useState<number | null>(null)
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set())
  const [selectedCol, setSelectedCol] = useState<string | null>(null)
  const [rangeSel, setRangeSel] = useState<RangeSel | null>(null)
  // 选区实时镜像：异步保存返回后据此判断用户是否已经点了别的单元格，避免把选中格抢回来
  const selectedRowRef = useRef<number | null>(null)
  const selectedColRef = useRef<string | null>(null)
  useEffect(() => { selectedRowRef.current = selectedRow }, [selectedRow])
  useEffect(() => { selectedColRef.current = selectedCol }, [selectedCol])
  const [editingCol, setEditingCol] = useState<string | null>(null)
  const [editingCell, setEditingCell] = useState<{ rowId: number; colKey: string } | null>(null)
  const [editValue, setEditValue] = useState('')
  const [formulaDraft, setFormulaDraft] = useState<string | null>(null)
  // “查看或编辑完整内容”框正在编辑的目标格：点别的单元格会先触发 blur 提交，
  // 那时选区已经切到新格，必须写回原来那一格，否则内容会跑到刚点的单元格上去
  const formulaTargetRef = useRef<{ rowId: number; colKey: string } | null>(null)
  const [summary, setSummary] = useState<{ label: string; sum: number | null; avg: number | null; count: number } | null>(null)
  const [pwLength, setPwLength] = useState(10)
  const [pwList, setPwList] = useState<string[]>([])
  const [pwCopied, setPwCopied] = useState('')

  // 密码生成器：数字+小写+大写全部启用，并排除易混淆字符 0O1iIl
  function generatePassword() {
    const ambiguous = new Set(['0', 'O', '1', 'i', 'I', 'l'])
    const pools = ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
      .map(pool => pool.split('').filter(c => !ambiguous.has(c)).join(''))
    const total = pools.join('')
    const chars: string[] = pools.map(pool => pool[Math.floor(Math.random() * pool.length)])
    while (chars.length < pwLength) chars.push(total[Math.floor(Math.random() * total.length)])
    for (let i = chars.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      const tmp = chars[i]; chars[i] = chars[j]; chars[j] = tmp
    }
    const password = chars.slice(0, pwLength).join('')
    setPwList(list => [password, ...list].slice(0, 60))
  }

  async function copyPassword(text: string) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const el = document.createElement('textarea')
      el.value = text
      el.style.position = 'fixed'
      el.style.opacity = '0'
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      document.body.removeChild(el)
    }
    setPwCopied(text)
    window.setTimeout(() => setPwCopied(''), 1200)
  }
  const [allSelected, setAllSelected] = useState(false)
  const [history, setHistory] = useState<any[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [sortCol, setSortCol] = useState<string | null>(initialFilter?.sortCol || null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initialFilter?.sortDir || 'asc')
  const [viewers, setViewers] = useState<Array<{ userId: number; username: string; role: string }>>([])
  const [me, setMe] = useState<{ id: number; username: string; role: string } | null>(null)
  // 别人正在编辑的单元格内容（key = rowId:colKey），实时显示，提交后自动消失
  const [remoteDrafts, setRemoteDrafts] = useState<Record<string, string>>({})
  const [actionMenu, setActionMenu] = useState<{ x: number; y: number; rowId: number; colKey: string | null } | null>(null)
  const [mobileEdit, setMobileEdit] = useState<{ rowId: number; colKey: string | null; drafts: Record<string, string> } | null>(null)

  const appliedViewRef = useRef(viewStampCache.get(sheetId) || 0)
  const appliedViewSigRef = useRef('')
  const localViewAtRef = useRef(0)
  // 本地刚改筛选时先挂起远端视图，避免直接把别人的筛选丢掉
  const pendingViewRef = useRef<{ payload: any; updatedAt: number } | null>(null)
  // 全量拉取节流，避免行数多（上万行）时反复整表拉取把页面卡死
  const lastLoadAtRef = useRef(0)
  // 拼音输入法组合中：此时不能改写受控值，否则首个字母会被吞掉
  const composingRef = useRef(false)
  // 桌面端“输入代理”输入框：选中单元格时始终聚焦一个真实输入框，拼音从第一个字母起就在输入框里原生组合，
  // 组合结束后再把整段文字交给编辑框，彻底避免首个字母被当成普通按键提前拦截而丢失
  const captureRef = useRef<HTMLInputElement | null>(null)
  // 最近一次真实按键时间（用于过滤外部软件直接注入的文字）
  const captureKeyAtRef = useRef(0)
  // 最近一次已经推给别人的“编辑中”内容，避免重复推送
  const lastSentDraftRef = useRef('')
  // 空白行进入编辑时输入框重建，首个字符需要等渲染完再补进去
  const pendingInputRef = useRef<{ rowId: number; colKey: string; value: string } | null>(null)
  // 单元格输入框统一使用同一个 DOM 节点（非编辑时透明做输入代理，编辑时直接显示），
  // 进入编辑不会重建输入框，也就不会闪烁；聚焦时禁止浏览器自动滚动，避免视图跳动
  const cellInputRef = useCallback((el: HTMLInputElement | null) => {
    captureRef.current = el
    if (el && document.activeElement !== el) el.focus({ preventScroll: true })
  }, [])
  const [captureEnabled, setCaptureEnabled] = useState(false)
  // SSE 回调里要用到“我是谁”，用 ref 保存最新值
  const meRef = useRef<{ id: number; username: string; role: string } | null>(null)
  // 会话已经过期（接口返回 401）：为真时不再重建推送连接，避免每几秒打一次 401 刷满服务端日志
  const authDeadRef = useRef(false)
  // 粘贴去重：同一次粘贴动作可能被多个事件入口（单元格输入框 / 容器 / 全局监听）重复触发，
  // 新建行的情况下重复提交会让服务端真的插入两条一模一样的行 —— 界面上就是“粘贴出两行”
  const lastPasteRef = useRef<{ sig: string; at: number }>({ sig: '', at: 0 })
  // 粘贴正在新建的行号：这些行号上的服务端新行就是本次粘贴建出来的，
  // 实时推送先到时也要按“本机的这一笔”认领，不能因为内容比对不上就让临时行和真实行同时留着（重复一行）
  const pasteCreatingRef = useRef<Set<number>>(new Set())
  // 粘贴是否正在执行：防止同一次粘贴被两个入口各跑一遍，把整段内容提交两次
  const pasteBusyRef = useRef(false)
  // 空白行录入“锁”：刚建好行的 id → 失效时间戳。在这段时间内，即使这一行不匹配当前的
  // 查找词/筛选条件也照样显示，避免“输入时闪一下就没了”（内容其实已经保存成功）。
  const lockedRowsRef = useRef<Map<number, number>>(new Map())
  // 别人刚新录入的行：查看端（尤其管理员）在查找/筛选状态下也要能看到这些新行，
  // 否则“用户刚填的一行在管理员那边永远不出现、只是闪一下”。只对新出现的行生效，60 秒后失效。
  const remoteNewRowsRef = useRef<Map<number, number>>(new Map())
  // 单元格级本地写锁：本机刚输入过的格子（行id → 列key → 内容/时间）。
  // 原来行级 60 秒保护会把整行的远端改动一起丢掉（管理员看不到别人对同一行的修改）；
  // 改成只锁“本机刚打过的格子”，同行的其它格子照常实时同步。
  const localCellAtRef = useRef<Map<number, Map<string, { v: any; at: number }>>>(new Map())
  // 编辑中内容的推送节流
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 组合期间缓存的内容（选中的单元格还没进入编辑时，组合发生在容器上）
  const composingBufRef = useRef('')
  // 组合开始时间：万一 compositionend 丢失，用它兜底解除组合状态，避免一直收不到实时同步
  const composingAtRef = useRef(0)
  // 本机正在编辑时暂存的远端改动，编辑结束后一次性应用
  const pendingRemoteRef = useRef<any[]>([])
  // 筛选结果缓存（按行对象复用，筛选条件变化时整体失效）
  const passCacheRef = useRef<{ sig: string; map: WeakMap<Row, boolean> }>({ sig: '', map: new WeakMap() })
  const writeSeqRef = useRef(0)
  const skipSigRef = useRef('')
  const lastBroadcastSigRef = useRef('')
  const remoteApplyingRef = useRef(false)
  const editingRef = useRef(false)
  const editingCellRef = useRef<{ rowId: number; colKey: string } | null>(null)
  // 输入框里“当前真实内容”的引用：受控状态在快速连续点击时可能还是旧值，
  // 提交时永远以这个 ref 为准，保证正在编辑的字符不会因为节点切换/状态延迟而丢掉
  const editValueRef = useRef('')
  // “查找”框是否正在输入中：输入期间不接受远端视图推送，避免正在打的字被覆盖
  const queryFocusRef = useRef(false)
  // 空白行“建行”请求：同一个临时行只建一次，后面的格子等这条请求返回后按格合并写入
  const rowCreateRef = useRef(new Map<number, Promise<any>>())
  // 空白行（临时负数 id）建行成功后被真实行替换：记住对应关系，
  // 否则建行期间用户还在这一格打字，提交时按临时 id 找不到行，刚输入的内容会被直接丢掉
  const tempToRealRef = useRef(new Map<number, number>())
  const savingRef = useRef(0)
  // 提交锁：避免回车 + blur 重复提交导致重复建行
  const commitGuardRef = useRef('')
  const scrollRestoredRef = useRef(false)
  const historyOpenRef = useRef(false)
  const historyVersionRef = useRef(0)
  const undoingRef = useRef(false)

  const boxRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const undoStackRef = useRef<UndoItem[]>(undoCache.get(sheetId) || [])
  const redoStackRef = useRef<UndoItem[]>(redoCache.get(sheetId) || [])
  const rowsRef = useRef<Row[]>([])
  // 本机最近编辑过这一行的时间：网络/数据库慢时，远端回传的整行快照常常是“改之前”的版本，
  // 直接应用会把刚录进去的内容盖掉（闪一下 / 慢慢消失），所以这段时间内不采用远端整行快照
  const localEditAtRef = useRef(new Map<number, number>())
  // 刚粘贴的行：20 秒内任何“从服务端整表拉取/增量回传”的数据都不许覆盖它们，
  // 否则粘贴后会被保存前的旧快照盖一下，看起来就是闪出一个旧内容
  const recentPasteRef = useRef(new Map<number, number>())
  const copiedRef = useRef<{ rows: string[][]; styles: Array<Array<Record<string, any>>>; startRow: number; startCol: number } | null>(null)
  const restoringScrollRef = useRef(false)
  const draggingRef = useRef(false)
  const draggingStartRef = useRef<{ row: number; col: number } | null>(null)
  const didDragRef = useRef(false)
  const clickedSelectedRef = useRef(false)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressPointRef = useRef<{ x: number; y: number } | null>(null)

  rowsRef.current = rows

  // 记录“这一格是本机刚输入的”，用于挡住远端旧快照把它盖回去
  function markLocalCell(rowId: number, key: string, value: any) {
    if (!Number.isFinite(rowId)) return
    let map = localCellAtRef.current.get(rowId)
    if (!map) { map = new Map(); localCellAtRef.current.set(rowId, map) }
    map.set(key, { v: value, at: Date.now() })
  }
  // 取这一行里本机最近输入过的格子（默认 90 秒），过期的顺手清掉
  function recentLocalCells(rowId: number, within = 90000): Record<string, any> | null {
    const map = localCellAtRef.current.get(rowId)
    if (!map) return null
    const now = Date.now()
    const out: Record<string, any> = {}
    let any = false
    map.forEach((item, key) => {
      if (now - item.at < within) { out[key] = item.v; any = true } else map.delete(key)
    })
    if (!map.size) localCellAtRef.current.delete(rowId)
    return any ? out : null
  }
  // 临时行（负数 id）被真实行替换时，把格子锁跟着迁过去，否则新建行后的输入照样会被旧快照盖掉
  function migrateLocalCells(fromId: number, toId: number) {
    const map = localCellAtRef.current.get(fromId)
    if (!map) return
    localCellAtRef.current.delete(fromId)
    const target = localCellAtRef.current.get(toId) || new Map<string, { v: any; at: number }>()
    map.forEach((item, key) => target.set(key, item))
    localCellAtRef.current.set(toId, target)
  }
  // 服务端这一行是不是“本机这笔临时行”建出来的：行号相同还不够（别人可能占用了同一个行号），
  // 再比对一下本机填过的格子内容，避免把粘贴的新行换成别人的行、又多出一条重复行
  function sameRowContent(tempRow: Row, incoming: any): boolean {
    const data = incoming?.data || {}
    const keys = Object.keys(tempRow.data || {}).filter(k => !k.startsWith('__'))
    let checked = 0
    for (const k of keys) {
      const mine = String(tempRow.data[k] ?? '').trim()
      if (!mine) continue
      checked += 1
      if (String(data[k] ?? '').trim() !== mine) return false
      if (checked >= 3) break
    }
    return checked > 0
  }

  const colsApi = isPage && pageId ? `/api/pages/${pageId}` : `/api/sheets/${sheetId}`
  const columnsApi = `/api/sheets/${sheetId}/columns`

  useEffect(() => {
    const cached = loadColsCache(sheetId)
    if (!cached) setCols(normalizeCols(columns))
  }, [columns, sheetId])

  useEffect(() => {
    const f = loadFilterCacheFromSession(sheetId)
    setQuery(f?.query || '')
    setFilters(f?.filters || {})
    setColorBg(f?.colorBg || new Set())
    setColorFont(f?.colorFont || new Set())
    setColorCol(f?.colorCol || null)
    setCondText(f?.condText || '')
    setCondMode(f?.condMode || 'contains')
    setShowYear(f?.showYear || false)
    setYearCols({ ...loadYearCols(sheetId), ...(f?.yearCols || {}) })
    setFilterQuery(f?.filterQuery || {})
    setSortCol(f?.sortCol || null)
    setSortDir(f?.sortDir || 'asc')
    setScrollTop(f?.scrollTop || 0)
    scrollRestoredRef.current = false
    const { undo, redo } = loadUndoRedoFromSession(sheetId)
    undoStackRef.current = undo
    redoStackRef.current = redo
    setSelectedRow(null)
    setSelectedRows(new Set())
    setSelectedCol(null)
    setRangeSel(null)
    setAllSelected(false)
    editingCellRef.current = null
    setEditingCell(null)
  }, [sheetId])

  useEffect(() => {
    setFormulaDraft(null)
  }, [selectedRow, selectedCol, sheetId])

  useEffect(() => {
    if (remoteApplyingRef.current) return
    const timer = setTimeout(() => {
      saveFilterCache(sheetId, {
        query, filters, filterQuery, colorBg, colorFont, colorCol, condText, condMode,
        showYear, yearCols, sortCol, sortDir, scrollTop,
      })
      saveYearCols(sheetId, yearCols)
    }, 300)
    return () => clearTimeout(timer)
  }, [sheetId, query, filters, filterQuery, colorBg, colorFont, colorCol, condText, condMode, showYear, yearCols, sortCol, sortDir, scrollTop])

  useEffect(() => {
    if (scrollRestoredRef.current) return
    if (!boxRef.current || !rows.length) return
    const target = loadFilterCacheFromSession(sheetId)?.scrollTop || 0
    restoringScrollRef.current = true
    boxRef.current.scrollTop = target
    requestAnimationFrame(() => { restoringScrollRef.current = false })
    scrollRestoredRef.current = true
  }, [sheetId, rows.length])

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      const t = e.target as HTMLElement
      if (!t.closest('.sheet-filter-panel')) setOpenCol(null)
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [])

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      const t = e.target as HTMLElement
      if (!t.closest('.history-panel') && !t.closest('[data-history-btn]')) setHistoryOpen(false)
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [])

  async function loadAll(force = false, silent = false) {
    if (!force) {
      const cached = rowsCache.get(sheetId)
      if (cached) {
        setRows(dedupeRows(cached))
        rowsRef.current = dedupeRows(cached)
        setLoading(false)
        return
      }
    }
    if (!silent) setLoading(true)
    lastLoadAtRef.current = Date.now()
    // 记录请求发出时的本地写入序号，返回时若有本地写入则不覆盖，避免刚粘贴/清空的内容被旧数据冲掉
    const startWriteSeq = writeSeqRef.current
    // 切换工作表时保留缓存内容，完整数据到齐后只替换一次，避免先显示部分行再闪动
    const showProgress = !silent && rowsRef.current.length === 0
    try {
      const firstRes = await fetch(`/api/rows?sheetId=${sheetId}&offset=0&limit=800`, { cache: 'no-store' }).catch(() => null)
      // 拉取失败（网络抖动/机器重启/会话过期）时保留当前数据，绝对不能把表格清空
      if (!firstRes || !firstRes.ok) return
      const first: any = await firstRes.json().catch(() => null)
      if (!first || !Array.isArray(first.rows)) return
      const firstList: Row[] = dedupeRows(first.rows)
      const total = Number(first?.total ?? firstList.length)
      let all = firstList
      if (showProgress && firstList.length) {
        updateRows(firstList)
        setLoading(false)
      }
      if (total > all.length) {
        // 每次拉 8000 行、每轮并发 2 个请求（原为 4：多人同时打开/刷新大表时瞬时压力过大，
        // 6 个请求同时打到数据库容易把连接池占满，导致这一波所有人一起变慢）
        const pageSize = 8000
        while (all.length < total) {
          const offsets: number[] = []
          for (let i = 0; i < 2; i++) {
            const offset = all.length + i * pageSize
            if (offset < total) offsets.push(offset)
          }
          if (!offsets.length) break
          const pages = await Promise.all(offsets.map(offset =>
            fetch(`/api/rows?sheetId=${sheetId}&offset=${offset}&limit=${pageSize}`, { cache: 'no-store' })
              .then(async r => (r.ok ? await r.json().catch(() => null) : null))
              .catch(() => null),
          ))
          // 任一页失败就放弃本次覆盖，避免只拿到一部分行造成“行变少/闪烁”
          if (pages.some(page => !page || !Array.isArray(page?.rows))) return
          const before = all.length
          for (const page of pages) all = all.concat(Array.isArray(page?.rows) ? page.rows : [])
          // 服务端没再返回新行时立即结束，避免 total 与实际行数不一致时死循环
          if (all.length === before) break
        }
      }
      if (!showProgress || total > firstList.length || !firstList.length) {
        if (writeSeqRef.current === startWriteSeq) {
          // 数据没变的行复用原对象，避免每次刷新重建整表造成闪烁（版本号相同即可认为内容一致）
          const prevMap = new Map(rowsRef.current.map(row => [row.id, row]))
          const nowTs = Date.now()
          const localTempsAll = rowsRef.current.filter(r => r.id < 0 && !r.data?.__deleted)
          const serverIndexesAll = new Set(all.map(item => item.rowIndex))
          // 正在编辑的空白临时行必须保留（否则打字时行会消失）；粘贴的临时行只要服务端已经有同号行
          // 就以服务端那条为准，否则残留一份和真实行同时显示，就是“多出一行”
          const localTemps = localTempsAll.filter(r => r._blank || !serverIndexesAll.has(r.rowIndex))
          const tempIndexes = new Set(localTemps.filter(r => r._blank).map(r => r.rowIndex))
          const serverRows = tempIndexes.size
            ? all.filter(item => {
              if (!tempIndexes.has(item.rowIndex)) return true
              const temp = localTemps.find(t => t._blank && t.rowIndex === item.rowIndex)
              // 同号且内容对得上：就是本机这笔临时行建出来的，保留本机临时行（内容更新）、跳过服务端旧快照；
              // 内容对不上说明行号被别的行占了，服务端这条照常保留
              return !temp || !sameRowContent(temp, item)
            })
            : all
          const merged = serverRows.map(item => {
            const old = prevMap.get(item.id)
            // 刚粘贴过的行：用本地内容，别被这次拉取里的旧快照盖掉（会闪一下旧内容）
            const pastedAt = recentPasteRef.current.get(item.id)
            if (old && pastedAt && nowTs - pastedAt < 20000) return old
            // 本机刚改过这一行：保存请求可能还在路上，服务端这份还是改之前的内容。
            // 直接拿它覆盖会让刚输入的文字/刚清除的行“先闪回旧样子、过一会儿才变回来”。
            // 这里不看版本号：本机乐观版本号可能落后于服务端，用版本号判断会把刚输入的内容盖掉。
            const editedAt = localEditAtRef.current.get(item.id)
            if (old && editedAt && nowTs - editedAt < 60000) return old
            // 本机刚输入过的格子，服务端这份还带着旧值：按格盖回本机内容，避免闪一下变旧/变空
            const lockedCells = item.data?.__deleted ? null : recentLocalCells(item.id)
            if (lockedCells) return { ...item, data: { ...item.data, ...lockedCells } }
            if (old && old.rowIndex === item.rowIndex && old.version === item.version) return old
            return item
          })
          // 本机正在录入的临时行（负数行号）和本机刚建好、服务端这份快照里还没出现的行，
          // 都不能被整表刷新丢掉（否则“刚输入的内容闪一下就没了”）。
          // 临时行按行号占位，服务端这份里同号的那条就是它刚建好的真实行（可能还是旧快照），
          // 上面的 serverRows 已经把它排除，这里保留本机临时行，避免同一行显示两遍或内容被旧快照覆盖。
          const serverIds = new Set(all.map(item => item.id))
          const keptLocal = rowsRef.current.filter(r => {
            if (r.id <= 0 || r._blank || r.data?.__deleted || serverIds.has(r.id)) return false
            const editedAt = localEditAtRef.current.get(r.id)
            if (editedAt && nowTs - editedAt < 60000) return true
            const lockUntil = lockedRowsRef.current.get(r.id)
            return Boolean(lockUntil && nowTs < lockUntil)
          })
          const finalRows = keptLocal.length || localTemps.length
            ? merged.concat(keptLocal, localTemps).sort((a, b) => a.rowIndex - b.rowIndex)
            : merged
          updateRows(finalRows)
        }
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    const cached = rowsCache.get(sheetId)
    if (cached) {
      setRows(cached)
      rowsRef.current = cached
      // 每次切回都在后台校验最新数据，但不清空当前表格
      void loadAll(true, true)
      return
    }
    void loadAll(false)
  }, [sheetId])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    setViewH(el.clientHeight)
    const onResize = () => setViewH(el.clientHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function updateRows(next: Row[]) {
    // 按 id 去重，避免同一行被重复插入后在不同位置重复显示同一内容
    const unique = dedupeRows(next)
    const prev = rowsRef.current
    // 数据完全没变化时不触发重渲染，避免实时轮询导致表格闪烁
    if (prev.length === unique.length && prev.every((r, i) => r === unique[i])) {
      rowsCache.set(sheetId, unique)
      return
    }
    setRows(unique)
    rowsCache.set(sheetId, unique)
    rowsRef.current = unique
  }

  function buildingViewPayload() {
    return {
      query,
      filters: Object.fromEntries(Object.entries(filters).map(([key, set]) => [key, Array.from(set)])),
      filterQuery,
      colorBg: Array.from(colorBg),
      colorFont: Array.from(colorFont),
      colorCol,
      condText,
      condMode,
      showYear,
      yearCols,
      sortCol,
      sortDir,
    }
  }

  function applyRemoteView(p: any) {
    const nextFilters: Record<string, Set<string>> = {}
    Object.entries(p?.filters || {}).forEach(([key, value]: any) => {
      nextFilters[key] = new Set((Array.isArray(value) ? value : []).map((item: any) => String(item)))
    })
    skipSigRef.current = payloadSignature(p)
    lastBroadcastSigRef.current = payloadSignature(p)
    remoteApplyingRef.current = true
    // 正在“查找”框里打字时绝不覆盖它：对方的旧视图回推会把正在输入的文字冲掉（闪一下、字没了）
    if (!queryFocusRef.current) setQuery(String(p?.query || ''))
    setFilters(nextFilters)
    setFilterQuery(p?.filterQuery && typeof p.filterQuery === 'object' ? p.filterQuery : {})
    setColorBg(new Set(Array.isArray(p?.colorBg) ? p.colorBg : []))
    setColorFont(new Set(Array.isArray(p?.colorFont) ? p.colorFont : []))
    setColorCol(p?.colorCol || null)
    setCondText(String(p?.condText || ''))
    setCondMode(p?.condMode || 'contains')
    setShowYear(Boolean(p?.showYear))
    setYearCols(prev => ({ ...prev, ...(p?.yearCols && typeof p.yearCols === 'object' ? p.yearCols : {}) }))
    setSortCol(p?.sortCol || null)
    setSortDir(p?.sortDir === 'desc' ? 'desc' : 'asc')
    setTimeout(() => { remoteApplyingRef.current = false }, 0)
  }

  // 应用远端筛选/视图：本地刚改过筛选就延后 1.6 秒再应用，既不覆盖自己刚选的，也不会把对方的筛选永久丢掉
  function applyRemoteViewIfNewer(state: any, allowRetry = true) {
    const updatedAt = Number(state?.updatedAt || 0)
    if (!state?.payload || updatedAt <= appliedViewRef.current) return
    if (Date.now() - localViewAtRef.current < 4000) {
      pendingViewRef.current = { payload: state.payload, updatedAt }
      if (allowRetry) {
        window.setTimeout(() => {
          const pending = pendingViewRef.current
          if (!pending) return
          pendingViewRef.current = null
          applyRemoteViewIfNewer({ payload: pending.payload, updatedAt: pending.updatedAt }, false)
        }, 1600)
      }
      return
    }
    const sig = payloadSignature(state.payload)
    if (sig === appliedViewSigRef.current) {
      appliedViewRef.current = updatedAt
      viewStampCache.set(sheetId, updatedAt)
      return
    }
    appliedViewRef.current = updatedAt
    viewStampCache.set(sheetId, updatedAt)
    appliedViewSigRef.current = sig
    applyRemoteView(state.payload)
  }

  useEffect(() => {
    editingRef.current = Boolean(editingCell || editingCol)
    editingCellRef.current = editingCell
  }, [editingCell, editingCol])

  useEffect(() => {
    // 触屏设备不启用输入代理：否则一选中单元格就弹出软键盘，手机端继续走长按/双击编辑
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
    setCaptureEnabled(!coarse)
  }, [])

  useEffect(() => { meRef.current = me }, [me])

  useEffect(() => {
    historyOpenRef.current = historyOpen
  }, [historyOpen])

  useEffect(() => () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current)
  }, [])

  function flushPendingRemote() {
    if (editingCellRef.current) return
    const list = pendingRemoteRef.current
    if (!list.length) return
    pendingRemoteRef.current = []
    applyChangedRows(list)
  }

  function queueRemoteChanges(changed: any[]) {
    if (!changed.length) return
    // 本机正在单元格里打字时先缓存远端改动，打完这一格再应用，避免打字过程被整表重渲染打断
    if (editingCellRef.current || pasteBusyRef.current || pasteCreatingRef.current.size) {
      pendingRemoteRef.current.push(...changed)
      window.setTimeout(flushPendingRemote, 400)
      return
    }
    applyChangedRows(changed)
  }

  function applyChangedRows(changed: any[]) {
    if (!changed.length) return
    const beforeIds = new Set(rowsRef.current.map(row => row.id))
    const byId = new Map(rowsRef.current.map(row => [row.id, row]))
    let touched = false
    // 本机自己粘贴/新建出来的行（服务端回推时替换掉的临时行）：它们不算“别人新录入的行”
    const ownNewIds = new Set<number>()
    // 只有行位置真的变了才需要重排序，否则保持原顺序（上万行时省掉每次排序）
    let orderChanged = false
    changed.forEach(item => {
      // 正在编辑的行先不覆盖，避免输入被远端数据冲掉
      if (editingCellRef.current?.rowId === item.id) return
      // 刚粘贴过的行同样先不覆盖
      const pastedAt = recentPasteRef.current.get(item.id)
      if (pastedAt && Date.now() - pastedAt < 20000) return
      touched = true
      let replacedRenderKey: number | undefined
      const existing = byId.get(item.id)
      // 本机刚改过这一行：以前是整行丢弃，结果别人对同一行其它格子的修改也一起丢了
      // （管理员那边就是“改了没同步”）。现在只保护本机刚输入/刚清空的那几格，
      // 整行被本机删除时仍然以本机为准（删除不能被旧快照救回来）。
      let incomingData: Record<string, any> = item.data
      const localEditedAt = localEditAtRef.current.get(item.id)
      if (localEditedAt && Date.now() - localEditedAt < 60000) {
        if (existing?.data?.__deleted) return
        const lockedCells = recentLocalCells(item.id)
        if (lockedCells) incomingData = { ...item.data, ...lockedCells }
      }
      // 本地版本更新时忽略（避免旧数据把刚编辑的内容盖回去）；版本相同但内容确实变了（批量保存/填色）则要更新
      if (existing) {
        // 删除/清空必须无条件生效：本机版本号万一比服务端高，也不能把已删除的行继续留在屏幕上
        const incomingDeleted = Boolean(incomingData?.__deleted)
        if (!incomingDeleted && existing.version > item.version) return
        if (existing.version === item.version && JSON.stringify(existing.data) === JSON.stringify(incomingData)) return
      }
      if (!existing || existing.rowIndex !== item.rowIndex) orderChanged = true
      // 本地刚粘贴/新建的临时行（负数 id）已经把内容显示在同一个行位置，
      // 这里直接用服务端的真实行替换掉它，否则同一行会短暂显示两次（看着像重复粘贴再闪掉）
      let mergedTempData: Record<string, any> | null = null
      if (!existing) {
        for (const [tempId, tempRow] of byId) {
          // 行号相同 + 内容对得上才算“本机这笔临时行”：
          // 只看行号的话，别人占了同一个行号时会把本机的粘贴行换成别人的行，随后又多出一条重复行
          if (tempId < 0 && tempRow.rowIndex === item.rowIndex && (sameRowContent(tempRow, item) || pasteCreatingRef.current.has(item.rowIndex))) {
            // 沿用临时行的渲染 key，让这一行原地替换（不重建 DOM，不闪）
            replacedRenderKey = tempRow._renderKey ?? tempId
            // 临时行里可能已经有本机刚输入、而服务端这份快照还没有的格子：
            // 用服务端数据打底、本机内容覆盖，整行换掉会把这些输入弄丢（本机空、服务端有）
            if (!tempRow.data?.__deleted) mergedTempData = tempRow.data
            // “本机刚改过”的登记跟着换到真实行 id 上，后续推送才不会再把它覆盖掉
            const tempEdited = localEditAtRef.current.get(tempId)
            if (tempEdited) {
              localEditAtRef.current.delete(tempId)
              localEditAtRef.current.set(item.id, tempEdited)
            }
            migrateLocalCells(tempId, item.id)
            ownNewIds.add(item.id)
            // 之前在临时行阶段可能已经被当成“别人新录入的行”置顶过，这里一并撤掉，避免它 60 秒后又闪掉
            remoteNewRowsRef.current.delete(item.id)
            byId.delete(tempId)
            // 同一行号上残留的其它临时行（重复粘贴产生的）一起清掉，避免同一行显示两遍
            byId.forEach((other, otherId) => {
              if (otherId < 0 && otherId !== tempId && other.rowIndex === item.rowIndex) byId.delete(otherId)
            })
            break
          }
        }
      }
      const finalData = mergedTempData ? { ...incomingData, ...mergedTempData } : incomingData
      // 同一个行号在本机已经有一条真实行了：说明服务端把同一条新建行建了两遍
      // （粘贴/新建时偶发），这里直接忽略后到的那条，否则同一位置会闪出两条一样的内容
      if (!existing && replacedRenderKey === undefined && !ownNewIds.has(item.id)) {
        const dup = Array.from(byId.values()).find(r =>
          r.id > 0 && !r._blank && r.rowIndex === item.rowIndex && !r.data?.__deleted)
        if (dup) return
      }
      byId.set(item.id, existing
        ? { ...existing, data: finalData, version: item.version, rowIndex: item.rowIndex }
        : { id: item.id, rowIndex: item.rowIndex, data: finalData, version: item.version, _renderKey: replacedRenderKey })
    })
    if (!touched) return
    // 别人改动过的行，本机一律先“置顶显示”：即使当前有查找/筛选条件、这一行不匹配，
    // 也要让对方正在输入/刚清空的内容立刻可见（管理员核对数据就靠这个）。
    // 只在新出现时才更新状态，避免每 5 秒轮询重复触发重渲染（那本身就会看起来闪一下）
    // 只有“改动前就已经在当前查找/筛选结果里看得见”的行才临时保留显示（防止编辑中的行突然消失）；
    // 原本不匹配当前查找条件的行，数据照常更新但不再被强行插进视图 ——
    // 否则管理员开着查找时，别人的改动会把不相关的行塞进结果里，用户端也会因此闪出不相关的内容
    const visibleBefore = new Set<number>()
    // 复用筛选结果缓存：每次推送都重算整张表会明显卡顿，这里只算新出现的行
    const passCache = passCacheRef.current.map
    rowsRef.current.forEach(r => {
      if (r.data.__deleted || r.data.__summary || r.data.__empty) return
      let ok = passCache.get(r)
      if (ok === undefined) { ok = passesFilters(r); passCache.set(r, ok) }
      if (ok) visibleBefore.add(r.id)
    })
    const pinIds: number[] = []
    const remoteNewUntil = Date.now() + 60000
    changed.forEach((item: any) => {
      const id = Number(item?.id)
      if (!Number.isFinite(id) || id <= 0) return
      if (item?.data?.__deleted) return
      // 别人刚新录入的行（本机之前没有这一行）：不管当前查找/筛选条件是否匹配都要显示出来，
      // 否则用户刚填的一行在管理员那边永远看不到，看起来就是“没有同步、闪一下就没了”
      if (!beforeIds.has(id)) {
        // 本机自己粘贴/新建的行不能按“别人新录入的行”临时置顶 60 秒：
        // 否则它会先被强行插进当前查找/筛选结果里，60 秒置顶失效后又“闪掉”，
        // 看起来就是“时不时多出一行、过一会又消失”
        if (ownNewIds.has(id) || pasteCreatingRef.current.has(Number(item?.rowIndex))) {
          remoteNewRowsRef.current.delete(id)
          return
        }
        pinIds.push(id)
        remoteNewRowsRef.current.set(id, remoteNewUntil)
        return
      }
      if (visibleBefore.has(id)) pinIds.push(id)
    })
    if (pinIds.length) {
      setPinnedIds(prev => {
        let hasNew = false
        const s = new Set(prev)
        pinIds.forEach(id => { if (!s.has(id)) { s.add(id); hasNew = true } })
        return hasNew ? s : prev
      })
    }
    const nextRows = orderChanged
      ? Array.from(byId.values()).sort((a, b) => a.rowIndex - b.rowIndex)
      : Array.from(byId.values())
    remoteApplyingRef.current = true
    updateRows(nextRows)
    remoteApplyingRef.current = false
  }

  // 在线状态 + 实时数据 + 筛选视图双向同步
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let lastVersion = ''
    let lastSince = ''
    let stuckSaving = 0
    let idleTicks = 0

    async function ping() {
      try {
        const query = lastSince ? `?since=${encodeURIComponent(lastSince)}` : ''
        const res = await fetch(`/api/sheets/${sheetId}/live${query}`, { method: 'POST', cache: 'no-store' })
        // 会话过期（401）：立刻停掉所有轮询与推送，回到登录页。
        // 不处理的话这个标签页会一直每几秒打一次接口，服务端日志里全是 401 报错，页面也一直不同步。
        if (res.status === 401) {
          authDeadRef.current = true
          cancelled = true
          if (timer) clearTimeout(timer)
          window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`)
          return
        }
        if (res.ok) {
          const data: any = await res.json().catch(() => ({}))
          if (cancelled) return
          const nextViewers = Array.isArray(data?.viewers) ? data.viewers : []
          setViewers(prev => JSON.stringify(prev) === JSON.stringify(nextViewers) ? prev : nextViewers)
          if (data?.me) {
            setMe(prev => prev && prev.id === data.me.id && prev.role === data.me.role ? prev : data.me)
          }
          // 轮询兜底时也同步“对方正在打的字”，SSE 断线也不会看不到
          {
            const draftList = Array.isArray(data?.drafts) ? data.drafts : []
            const myId = meRef.current?.id
            const nextDrafts: Record<string, string> = {}
            draftList.forEach((item: any) => {
              if (myId != null && Number(item?.updatedBy) === myId) return
              const t = String(item?.value ?? '')
              if (t) nextDrafts[`${item.rowId}:${item.colKey}`] = t
            })
            setRemoteDrafts(prev => (JSON.stringify(prev) === JSON.stringify(nextDrafts) ? prev : nextDrafts))
          }

          // 同步共享筛选：这一步出错不能影响下面的数据同步（否则整段同步会被跳过，看起来就是“对方改了但我没更新”）
          try {
            const state = data?.viewState
            if (state?.payload) applyRemoteViewIfNewer(state)
          } catch {}

          const historyVersion = Number(data?.historyVersion || 0)
          if (historyVersion > historyVersionRef.current) {
            historyVersionRef.current = historyVersion
            if (historyOpenRef.current) void openHistory(false)
          }

          // 保存状态异常卡住时自动释放，避免实时同步被永久阻塞
          if (savingRef.current > 0) {
            stuckSaving += 1
            if (stuckSaving > 1) { savingRef.current = 0; stuckSaving = 0 }
          } else {
            stuckSaving = 0
          }

          const versionKey = String(data?.dataVersion || '')
          if (!lastVersion) {
            lastVersion = versionKey
            lastSince = versionKey.split('|')[0] || ''
          } else if (versionKey !== lastVersion) {
            // 正在保存/撤销时保留游标，下一次继续取同一批变更
            if (savingRef.current === 0 && !undoingRef.current) {
              const changed = Array.isArray(data?.changes) ? data.changes : []
              if (changed.length) queueRemoteChanges(changed)
              const realCount = rowsRef.current.filter(row => !row._blank).length
              // 上万行的表连续整表拉取会把页面卡死，这里限制最短 5 秒一次
              const needFull = !changed.length || data?.changesTruncated || Number(data?.rowCount) !== realCount
              if (needFull && !editingRef.current && Date.now() - lastLoadAtRef.current > 5000) {
                await loadAll(true, true)
              }
              lastVersion = versionKey
              lastSince = versionKey.split('|')[0] || ''
            }
          }
        }
      } catch {}
      // 兜底：空闲 60 秒后静默校验一次完整数据，避免任何增量异常导致长时间不同步
      idleTicks += 1
      if (idleTicks >= 30 && !editingRef.current && savingRef.current === 0) {
        idleTicks = 0
        if (document.visibilityState === 'visible') await loadAll(true, true)
      }
      // 兜底轮询：SSE 正常时基本用不到；SSE 断了也能在 2 秒内补上别人的改动。
      // 服务端的 /live 已经按上次时间点做过短路（没人改就只查一条索引），这里不用再 1 秒一次把库压满
      if (!cancelled) timer = setTimeout(ping, 2000)
    }

    function pingNow() {
      if (cancelled) return
      if (timer) clearTimeout(timer)
      void ping()
    }

    function onVisible() {
      if (document.visibilityState === 'visible') pingNow()
    }

    void ping()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', pingNow)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', pingNow)
      fetch(`/api/sheets/${sheetId}/live`, { method: 'DELETE' }).catch(() => {})
    }
  }, [sheetId])

  // SSE 实时推送：数据/在线状态/共享筛选一旦变化立即下发
  useEffect(() => {
    if (typeof EventSource === 'undefined') return
    let closed = false
    let source: EventSource | null = null
    // 最后收到任何一条推送的时间：用来发现“连接还在、但再也收不到消息”的静默挂死
    let lastMsgAt = Date.now()

    const attach = (src: EventSource) => {
    src.addEventListener('ping', () => { lastMsgAt = Date.now() })

    src.addEventListener('presence', (ev: MessageEvent) => {
      if (closed) return
      lastMsgAt = Date.now()
      try {
        const payload = JSON.parse(ev.data)
        const nextViewers = Array.isArray(payload?.viewers) ? payload.viewers : []
        setViewers(prev => JSON.stringify(prev) === JSON.stringify(nextViewers) ? prev : nextViewers)
        if (payload?.me) setMe(prev => prev && prev.id === payload.me.id && prev.role === payload.me.role ? prev : payload.me)
      } catch {}
    })

    src.addEventListener('rows', (ev: MessageEvent) => {
      if (closed) return
      lastMsgAt = Date.now()
      try {
        const payload = JSON.parse(ev.data)
        // 首次（含断线重连）推送：断线期间可能有人改过数据，必须补一次全量，否则会一直停在旧数据
        if (payload?.initial) {
          if (Date.now() - lastLoadAtRef.current > 3000) void loadAll(true, true)
          return
        }
        // 只在拼音组合时暂停，避免打断输入；正在编辑的那一行由 applyChangedRows 单独跳过
        if (composingRef.current) {
          // 组合状态超过 3 秒说明 compositionend 丢了（输入法切换/焦点丢失），必须解除，否则永远收不到同步
          if (Date.now() - composingAtRef.current < 3000) return
          composingRef.current = false
        }
        const changed = Array.isArray(payload?.changes) ? payload.changes : []
        if (changed.length) queueRemoteChanges(changed)
        const realCount = rowsRef.current.filter(row => !row._blank).length
        const serverCount = Number(payload?.rowCount)
        // 服务器行数变少说明有人撤销/删除了行，本机的旧行必须立刻丢掉
        if (Number.isFinite(serverCount) && serverCount < realCount) {
          void loadAll(true, true)
          return
        }
        const needFull = payload?.changesTruncated || (Number.isFinite(serverCount) && serverCount !== realCount)
        if (needFull && !editingRef.current && Date.now() - lastLoadAtRef.current > 5000) void loadAll(true, true)
      } catch {}
    })

    src.addEventListener('view', (ev: MessageEvent) => {
      if (closed) return
      lastMsgAt = Date.now()
      try {
        applyRemoteViewIfNewer(JSON.parse(ev.data))
      } catch {}
    })

    // 别人正在编辑的单元格内容：实时显示在对应格子上，提交后自动消失
    src.addEventListener('drafts', (ev: MessageEvent) => {
      if (closed) return
      lastMsgAt = Date.now()
      try {
        const payload = JSON.parse(ev.data)
        const list = Array.isArray(payload?.drafts) ? payload.drafts : []
        const myId = meRef.current?.id
        const next: Record<string, string> = {}
        list.forEach((item: any) => {
          // 过滤掉自己账号的草稿：否则自己刚提交的格子会先显示蓝色草稿文字、随后被正式内容替换，
          // 看起来就是“闪一下、内容消失”。（不同账号之间照常实时显示）
          if (myId != null && Number(item?.updatedBy) === myId) return
          const text = String(item?.value ?? '')
          if (text) next[`${item.rowId}:${item.colKey}`] = text
        })
        setRemoteDrafts(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
      } catch {}
    })
    }

    const connect = () => {
      if (authDeadRef.current) return
      try {
        source = new EventSource(`/api/sheets/${sheetId}/stream`)
      } catch { return }
      attach(source)
    }
    connect()

    // 守望：超过 12 秒一条推送都没收到（服务端每 5 秒有 ping），说明这条长连接已经静默挂死
    // （切网/代理断开时浏览器不会自己重连）。主动重建连接，实时同步立刻恢复。
    const watchdog = setInterval(() => {
      if (closed || authDeadRef.current) return
      if (Date.now() - lastMsgAt < 12000) return
      lastMsgAt = Date.now()
      try { source?.close() } catch {}
      connect()
      // 顺便补一次全量，断线期间别人的改动不会漏
      void loadAll(true, true)
    }, 4000)

    return () => {
      closed = true
      clearInterval(watchdog)
      source?.close()
    }
  }, [sheetId])

  // 导出 Excel 时把当前筛选/排序一起带上（下载按钮读这个值拼 URL），保证导出结果与网页看到的一致
  useEffect(() => {
    try {
      const activeCols = Object.keys(filters).filter(k => filters[k] && filters[k].size)
      const params = new URLSearchParams()
      if (activeCols.length === 1) {
        params.set('filterCol', activeCols[0])
        params.set('filterValues', Array.from(filters[activeCols[0]]).join('\u0001'))
      }
      if (sortCol) {
        params.set('sortCol', sortCol)
        params.set('sortDir', sortDir)
      }
      sessionStorage.setItem(`sheet_export_qs_${sheetId}`, params.toString())
    } catch {}
  }, [sheetId, filters, sortCol, sortDir])

  useEffect(() => {
    if (!me) return
    const sig = viewSignature({
      query, filters, filterQuery, colorBg, colorFont, colorCol, condText, condMode, showYear, yearCols, sortCol, sortDir,
    })
    if (sig === skipSigRef.current) return
    if (!lastBroadcastSigRef.current) { lastBroadcastSigRef.current = sig; return }
    if (sig === lastBroadcastSigRef.current) return
    // 自己正在改筛选（比如在“查找”框里打字）时立刻打上时间戳：
    // 否则服务端把我们上一次推送的旧视图回推回来，会把正在输入的文字覆盖掉（闪一下、字没了）
    localViewAtRef.current = Date.now()
    const handle = setTimeout(() => {
      lastBroadcastSigRef.current = sig
      localViewAtRef.current = Date.now()
      const body = JSON.stringify({ payload: buildingViewPayload() })
      const send = (retry: number) => {
        fetch(`/api/sheets/${sheetId}/view-state`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body,
        }).then(async res => {
          if (!res.ok) {
            // 推送失败（网络抖动/机器重启）时重试一次，避免对方的筛选永远收不到
            if (retry > 0) window.setTimeout(() => send(retry - 1), 800)
            return
          }
          // 记住自己这次推送在服务端的时间戳：比它更旧的视图回推（包括延后重试的旧筛选）
          // 一律忽略，否则查找框会回弹成上一次查找的内容
          const data = await res.json().catch(() => null)
          const at = Number(data?.updatedAt) || 0
          if (at > appliedViewRef.current) {
            appliedViewRef.current = at
            viewStampCache.set(sheetId, at)
          }
          if (pendingViewRef.current && pendingViewRef.current.updatedAt <= appliedViewRef.current) {
            pendingViewRef.current = null
          }
        }).catch(() => {
          if (retry > 0) window.setTimeout(() => send(retry - 1), 800)
        })
      }
      send(1)
    }, 400)
    return () => clearTimeout(handle)
  }, [sheetId, me?.id, me?.role, query, filters, filterQuery, colorBg, colorFont, colorCol, condText, condMode, showYear, yearCols, sortCol, sortDir])

  function pushUndoSnapshot(snapshot: Row[]) {
    const item: UndoItem = { rows: snapshot }
    undoStackRef.current.push(item)
    if (undoStackRef.current.length > 50) undoStackRef.current.shift()
    redoStackRef.current = []
    undoCache.set(sheetId, undoStackRef.current)
    redoCache.set(sheetId, redoStackRef.current)
    return item
  }

  // 单格编辑的历史写入合并缓冲：连续敲格子时每 2 秒合并成一条历史。
  // 原来每保存一个格子都要插入一条整行 JSON 快照，多人同时编辑时这是最主要的写放大来源。
  const pendingHistoryRef = useRef<{ changes: Map<number, any>; timer: number | null }>({
    changes: new Map(),
    timer: null,
  })

  function queueEditHistory(changes: any[]) {
    const buf = pendingHistoryRef.current
    for (const c of changes) {
      const old = buf.changes.get(c.id)
      // 同一行连续编辑：保留最早的 prevData + 最新的 nextData，撤销一次能回到这串编辑之前
      buf.changes.set(c.id, old ? { ...c, prevData: old.prevData } : c)
    }
    if (buf.timer != null) return
    buf.timer = window.setTimeout(() => {
      buf.timer = null
      const list = Array.from(buf.changes.values())
      buf.changes.clear()
      // 改完又改回原样的行不产生无意义历史
      const real = list.filter(c => JSON.stringify(c.prevData) !== JSON.stringify(c.nextData))
      if (!real.length) return
      void fetch('/api/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tableName: 'ExcelSheet',
          recordId: sheetId,
          reason: 'edit-cell',
          snapshot: { changes: real },
        }),
      }).catch(() => {})
    }, 2000)
  }

  async function logSheetHistory(reason: string, prev: Row[], next: Row[], onlyIds?: Set<number>, undoItem?: UndoItem) {
    savingRef.current += 1
    try {
      const prevMap = new Map(prev.map(r => [r.id, r.data]))
      const changes = next
        .filter(r => !r._blank && r.id > 0 && (!onlyIds || onlyIds.has(r.id)))
        .map(r => ({ id: r.id, rowIndex: r.rowIndex, prevData: prevMap.get(r.id) ?? null, nextData: r.data }))
        .filter(c => JSON.stringify(c.prevData) !== JSON.stringify(c.nextData))
      if (!changes.length) return null
      // 单格编辑走合并缓冲：不产生 historyId，撤销时仍用本地快照即时回滚（行为不变，只是少写库）
      if (reason === 'edit-cell') {
        queueEditHistory(changes)
        return null
      }
      const res = await fetch('/api/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tableName: 'ExcelSheet',
          recordId: sheetId,
          reason,
          snapshot: { changes },
        }),
      })
      const data: any = await res.json().catch(() => ({}))
      const historyId = res.ok ? Number(data?.id) : 0
      if (undoItem && historyId) {
        undoItem.historyId = historyId
        // 保留 rows 快照：撤销时先在本地立刻回滚（秒响应），再让服务端同步
        saveUndoRedoToSession(sheetId, undoStackRef.current, redoStackRef.current)
      }
      return historyId || null
    } catch { return null }
    finally { savingRef.current = Math.max(0, savingRef.current - 1) }
  }

  function applySnapshot(snapshot: Row[]) {
    const target = new Map(snapshot.map(row => [row.id, row]))
    updateRows(rowsRef.current.map(row => {
      const before = target.get(row.id)
      return before ? { ...row, data: before.data, rowIndex: before.rowIndex } : row
    }))
  }

  async function persistRowsSnapshot(snapshot: Row[]) {
    const current = new Map(rowsRef.current.map(row => [row.id, row.data]))
    const payload = snapshot
      .filter(r => !r._blank && r.id > 0 && JSON.stringify(current.get(r.id)) !== JSON.stringify(r.data))
      .map(r => ({ id: r.id, data: r.data }))
    savingRef.current += 1
    try {
      for (const batch of chunk(payload, 500)) {
        const res = await fetch('/api/rows/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, rows: batch, reason: 'undo-redo' }),
        })
        if (!res.ok) throw new Error('撤销保存失败')
      }
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  function applyHistoryResult(result: any) {
    if (result.replaceAll && Array.isArray(result.rows)) {
      updateRows(result.rows)
      return
    }
    const restored = new Map<number, Row>()
    if (Array.isArray(result.rows)) result.rows.forEach((row: Row) => restored.set(row.id, row))
    if (result.row) restored.set(result.row.id, result.row)
    const deletedIds = new Set<number>(Array.isArray(result.deletedIds) ? result.deletedIds.map(Number) : [])
    const existing = new Set(rowsRef.current.map(row => row.id))
    const next = rowsRef.current
      .filter(row => !deletedIds.has(row.id))
      .map(row => restored.get(row.id) || row)
    restored.forEach((row, id) => { if (!existing.has(id)) next.push(row) })
    updateRows(next)
  }

  async function runHistoryUndo(item: UndoItem, direction: 'prev' | 'next') {
    const res = await fetch('/api/history/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tableName: 'ExcelSheet', recordId: sheetId, historyId: item.historyId, direction }),
    })
    const result: any = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(result?.error || `请求失败（${res.status}）`)
    applyHistoryResult(result)
  }

  async function saveCell(row: Row, key: string, value: any) {
    if (readOnly) return
    writeSeqRef.current += 1
    localEditAtRef.current.set(row.id, Date.now())
    // 日期列只输入月/日时，自动补全为完整年月日再保存
    const label = cols.find(c => c.key === key)?.label || ''
    if (/日期|时间|出生|生日|下款|结束|收款|还款|期限|年份/.test(label)) value = normalizeDateInput(value)
    // 锁住这一格：远端推送/整表刷新带回的旧快照不能把它盖回去（本机丢、管理员有）
    markLocalCell(row.id, key, value)
    const prevSnapshot = rowsRef.current
    // 状态列下拉等不经过 startCellEdit 的保存路径，这里同样把该行固定显示，避免被筛选条件筛掉后“变空再出现”
    setPinnedIds(prev => {
      if (prev.has(row.id)) return prev
      const s = new Set(prev)
      s.add(row.id)
      return s
    })
    // 这一行原本是不是“已清空/已删除”状态：如果是，写入内容时必须整行提交把删除标记去掉，
    // 否则服务端那行还带着删除标记，本机看着有内容、管理员那边一直看不到
    const wasDeleted = Boolean(row.data.__deleted)
    const next = { ...row, data: { ...row.data, [key]: value } }
    // 清空最后一个单元格后整行已无内容，直接删除该行，不保留空行号
    if (String(value ?? '').trim() === '' && cols.every(c => String(next.data[c.key] ?? '').trim() === '')) {
      next.data = { ...next.data, __deleted: true }
    } else if (next.data.__deleted) {
      // 往“已清空/已删除”的行里重新写入内容时必须去掉删除标记，否则这一格刚输入就被隐藏
      // （本机和对方都看不到），表现就是“闪一下就没了”
      next.data = { ...next.data }
      delete next.data.__deleted
    }
    savingRef.current += 1
    try {
      if (row._blank) {
        if (value === '' || value == null) return
        // 这一行可能已经建好了（临时行已被真实行替换）：直接按格合并到真实行。
        // 以前这里找不到临时行就什么都不做，建行之后继续输入的格子只在服务端有、本机不显示，
        // 表现就是“本机闪一下丢了、管理员那边却有”。
        const realId = tempToRealRef.current.get(row.id)
        if (realId) {
          markLocalCell(realId, key, value)
          const alive = rowsRef.current.some(r => r.id === realId)
          if (alive) {
            updateRows(rowsRef.current.map(r => r.id === realId ? { ...r, data: { ...r.data, [key]: value } } : r))
          }
          await fetch(`/api/rows/${realId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ colKey: key, value }),
          }).catch(() => {})
          return
        }
        // 临时行已经在列表里：先把输入的内容落到这一行，建行返回后就地换成真实行，
        // 中间不会出现“内容先消失再出现”的闪烁
        const inList = rowsRef.current.some(r => r.id === row.id)
        if (inList) {
          // 只合并这一格，不能用发起保存时的整行快照替换（会把刚输入的其它格盖回空值）
          updateRows(rowsRef.current.map(r => r.id === row.id ? { ...r, data: { ...r.data, [key]: value } } : r))
        } else {
          setPendingBlank(prev => ({ ...prev, [row.id]: next.data }))
        }
        try {
          // 关键：同一条空白行只允许“建一次行”。
          // 建行请求在慢网/慢库下要好几秒，用户这时已经在同一行继续填下一格；
          // 以前每格都会再 POST 一次 /api/rows，同一行被拆成好几条真实行，
          // 界面上就是“有的格子存上了、有的没存”。
          const inflight = rowCreateRef.current.get(row.id)
          let serverRow: any
          if (inflight) {
            serverRow = await inflight
            // 行已经建好了，这一格按“单元格合并”写进去
            await fetch(`/api/rows/${serverRow.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ colKey: key, value: next.data[key] }),
            }).catch(() => {})
          } else {
            const task = (async () => {
              const res = await fetch('/api/rows', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sheetId, data: next.data, rowIndex: row.rowIndex }),
              })
              const data: any = await res.json().catch(() => ({}))
              if (!res.ok || !data.row) throw new Error(data?.error || '新增内容保存失败')
              return data.row
            })()
            rowCreateRef.current.set(row.id, task)
            task.catch(() => { if (rowCreateRef.current.get(row.id) === task) rowCreateRef.current.delete(row.id) })
            serverRow = await task
          }
          // 落在原来的位置：临时行就地在同一位置换成真实行（沿用渲染 key，不重建该行、不闪烁）
          const realRow: Row = { ...serverRow, _renderKey: row._renderKey ?? row.id }
          // 建行期间同一行又填了别的格子：把这些内容一起并到这条真实行上，不能丢。
          // 注意要并“临时行此刻的完整数据”——建行请求带的是发起那一刻的快照，之后输入的格子
          // 只在临时行里，只并 next.data 会把它们弄丢（本机丢、服务端有，就是两端内容不一致）。
          const tempNow = rowsRef.current.find(r => r.id === row.id)?.data ?? {}
          const existingRealNow = rowsRef.current.find(r => r.id === realRow.id)?.data ?? {}
          // 顺序很重要：tempNow（临时行此刻的实时数据）必须放在最后。
          // next.data 是本次保存“开始时”的整行快照，快速连打几格时它会比 tempNow 旧，
          // 放在最后就会把建行期间后来输入的格子又盖回空值（本机丢、服务端有）。
          const mergedData: any = { ...realRow.data, ...existingRealNow, ...next.data, ...tempNow }
          delete mergedData.__deleted
          realRow.data = mergedData
          // 去掉临时行；如果这条真实行已经在列表里（建行请求先返回过），就原地更新，
          // 绝不能再追加一条同 id 的行，否则同一行会渲染两遍、看着就是一闪
          const hasReal = rowsRef.current.some(r => r.id === realRow.id)
          const base = rowsRef.current
            .filter(r => r.id !== row.id)
            .map(r => r.id === realRow.id ? { ...realRow, _renderKey: r._renderKey ?? realRow._renderKey } : r)
          if (!hasReal) base.push(realRow)
          base.sort((a, b) => a.rowIndex - b.rowIndex)
          const nextRows = base
          updateRows(nextRows)
          // 记住“临时行 → 真实行”的对应关系，并让编辑状态的指向跟着换过去：
          // 建行期间用户还在这一格继续打字，提交时必须按真实行 id 找到这一行，否则内容会丢
          tempToRealRef.current.set(row.id, realRow.id)
          // 格子锁也要跟到真实行 id 上，否则建行后这一格立刻能被旧快照盖掉
          migrateLocalCells(row.id, realRow.id)
          // “本机刚改过”的登记也要跟到真实行上：否则新行的保护只挂在临时 id 上，
          // 建行后实时同步/整表刷新可以随意用服务端的旧快照覆盖这一行，
          // 表现就是“新录入的内容闪一下就空了”
          {
            const prevAt = localEditAtRef.current.get(row.id)
            localEditAtRef.current.delete(row.id)
            localEditAtRef.current.set(realRow.id, Math.max(prevAt ?? 0, Date.now()))
          }
          if (editingCellRef.current?.rowId === row.id) {
            editingCellRef.current = { rowId: realRow.id, colKey: editingCellRef.current.colKey }
            setEditingCell({ rowId: realRow.id, colKey: editingCellRef.current.colKey })
          }
          // 真实行已在列表里，立刻清掉占位数据，否则虚拟行和真实行会同时显示同一内容再消失（闪烁）
          setPendingBlank(prev => {
            if (prev[row.id] === undefined) return prev
            const copy = { ...prev }
            delete copy[row.id]
            return copy
          })
          setPinnedIds(prev => {
            const s = new Set(prev)
            s.delete(row.id)
            s.add(realRow.id)
            return s
          })
          // 这一行是自己刚录入的：60 秒内即使不匹配查找词/筛选条件也保持显示（录入锁）
          lockedRowsRef.current.set(realRow.id, Date.now() + 60000)
          const undoItem = pushUndoSnapshot(prevSnapshot)
          // 只有用户还停在这一行时才更新选区；已经点了别的单元格就不要抢回来（否则会“跳到别的格”）
          if (selectedRowRef.current === row.id) {
            applySelection(realRow.id, selectedColRef.current)
          }
          void logSheetHistory('edit-cell', prevSnapshot, nextRows, new Set([realRow.id]), undoItem)
          return
        } finally {
          setPendingBlank(prev => {
            if (prev[row.id] === undefined) return prev
            const copy = { ...prev }
            delete copy[row.id]
            return copy
          })
        }
      }

      // 撤销快照只存这一行，避免每次编辑都复制整张表（上万行时多次撤销会明显卡顿）
      const undoItem = pushUndoSnapshot([row])
      // 本地先把版本号 +1：提交后到服务端返回前，实时同步可能推来这一行的“旧快照”，
      // 版本号还是旧值，会被当成“同版本不同内容”直接覆盖，表现为闪一下、刚输入的内容丢失。
      // 本地版本领先旧快照后，这类过期数据会被 applyChangedRows 忽略。
      next.version = (row.version ?? 1) + 1
      // 关键：本地只把“这一格”合到当前最新的行数据上，不能拿发起保存时的那份整行快照去替换。
      // 同一行连续快速打几格时，几次保存会同时在飞；以前每次都用各自的旧快照整行替换，
      // 后一次就会把前一次刚输入的格子又盖回空值 —— 表现就是“刚打好的格子闪一下就空了”，
      // 而且本机和服务端（服务端是按格合并的）会显示成不同的内容。
      const nextRows = rowsRef.current.map(r => {
        if (r.id !== row.id) return r
        const data: Record<string, any> = { ...r.data, [key]: (next.data as any)[key] }
        if (next.data.__deleted) data.__deleted = true
        else if (data.__deleted) delete data.__deleted
        return { ...r, data, version: Math.max(r.version ?? 1, (row.version ?? 1) + 1) }
      })
      updateRows(nextRows)
      // 改完的内容在当前筛选下即使不再匹配也先保留显示，避免“刚改完的行直接消失、要清筛选才找得到”
      setPinnedIds(prev => (prev.has(row.id) ? prev : new Set(prev).add(row.id)))
      // 记录历史不阻塞保存：慢的时候一次要好几秒，会拖慢连续录入
      void logSheetHistory('edit-cell', prevSnapshot, nextRows, new Set([row.id]), undoItem)
      // 只提交“这一格”的改动（colKey/value），由服务端合并到最新行数据里。
      // 之前提交整行的旧快照，同一行连续快速编辑多个单元格时，先发的请求会把后改的格子覆盖掉，
      // 表现为“有的单元格有内容、有的没保存”。
      // 粘贴新建、还没换成真实行的临时行：服务端没有这个负数 id，直接 PATCH 一定失败。
      // 先只落到本地，粘贴回包把临时行换成真实行时会把这几格的差异补写到服务端。
      if (row.id < 0) return
      let res = await fetch(`/api/rows/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next.data.__deleted || wasDeleted
          // 整行已清空要删除这一行 / 原本是删除状态要恢复：都必须提交整行数据，不能只合并单格
          ? { data: next.data, version: row.version }
          : { data: next.data, version: row.version, colKey: key, value: next.data[key] }),
      })
      let data: any = await res.json().catch(() => ({}))
      let retry = 0
      while (!res.ok && data?.error === '冲突' && retry < 2) {
        retry += 1
        const latestRes = await fetch(`/api/rows/${row.id}`)
        const latest: any = latestRes.ok ? await latestRes.json().catch(() => ({})) : {}
        const base = latest?.row?.data || {}
        res = await fetch(`/api/rows/${row.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            // 整行已清空（要删除这一行）或原本是删除状态（要恢复）时必须提交整行，否则重试会把删除标记丢掉
            data: next.data.__deleted || wasDeleted ? { ...next.data } : { ...base, [key]: (next.data as any)[key] },
            version: latest?.row?.version ?? row.version,
          }),
        })
        data = await res.json().catch(() => ({}))
      }
      if (!res.ok) throw new Error(data?.error || '保存失败')
      if (data.row) {
        // 只同步版本号，绝不用服务端返回的整行覆盖本地。
        // 同一行连续改多个格子时几个保存请求同时在飞、返回顺序不定，
        // 用“当时的整行内容”覆盖本地会把刚输入的另一格抹掉（闪一下、内容消失）。
        const target = rowsRef.current.find(r => r.id === data.row.id)
        if (target) target.version = Math.max(target.version ?? 1, data.row.version ?? 1)
        // 再核对一次服务端到底存成了什么：万一被并发的旧写法盖掉（或请求里丢了字符），
        // 这里补写一次，保证“本机看到的”和“管理员看到的”始终一致
        if (!next.data.__deleted) {
          const want = String((next.data as any)[key] ?? '')
          const got = String((data.row.data || {})[key] ?? '')
          if (want !== got) {
            await fetch(`/api/rows/${row.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ data: {}, version: data.row.version, colKey: key, value: want }),
            }).catch(() => {})
          }
        }
      }
    } catch (e: any) {
      alert(e?.message || '保存失败，请重试')
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  async function undo() {
    if (undoingRef.current) return
    const item = undoStackRef.current[undoStackRef.current.length - 1]
    if (!item) return alert('没有可撤销的操作')
    undoingRef.current = true
    savingRef.current += 1
    const beforeOperation = rowsRef.current
    try {
      // 先在本地立即回滚，界面秒响应；随后再让服务端同步（失败会自动重新拉取）
      if (item.rows?.length) applySnapshot(item.rows)
      if (item.historyId) {
        await runHistoryUndo(item, 'prev')
      } else {
        await persistRowsSnapshot(item.rows)
      }
      undoStackRef.current.pop()
      redoStackRef.current.push(item.historyId ? item : { rows: beforeOperation })
      saveUndoRedoToSession(sheetId, undoStackRef.current, redoStackRef.current)
    } catch (e: any) {
      alert('撤销失败：' + (e?.message || '请重试'))
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
      undoingRef.current = false
    }
  }

  async function redo() {
    if (undoingRef.current) return
    const item = redoStackRef.current[redoStackRef.current.length - 1]
    if (!item) return alert('没有可恢复的操作')
    undoingRef.current = true
    savingRef.current += 1
    const beforeOperation = rowsRef.current
    try {
      if (!item.historyId && item.rows?.length) applySnapshot(item.rows)
      if (item.historyId) {
        await runHistoryUndo(item, 'next')
      } else {
        await persistRowsSnapshot(item.rows)
      }
      redoStackRef.current.pop()
      undoStackRef.current.push(item.historyId ? item : { rows: beforeOperation })
      saveUndoRedoToSession(sheetId, undoStackRef.current, redoStackRef.current)
    } catch (e: any) {
      alert('恢复失败：' + (e?.message || '请重试'))
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
      undoingRef.current = false
    }
  }

  // 行状态、日期显示结果都按行对象/内容缓存：整表重渲染时每个格子都会调用，
  // 原先每格都要把整行列扫一遍、再跑一遍正则，格子多的时候明显卡顿
  const rowStatusCacheRef = useRef<WeakMap<Row, string>>(new WeakMap())
  const displayCacheRef = useRef<Map<string, string>>(new Map())
  useEffect(() => { rowStatusCacheRef.current = new WeakMap(); displayCacheRef.current.clear() }, [cols])

  function rowStatusOf(row: Row): string {
    const cache = rowStatusCacheRef.current
    const hit = cache.get(row)
    if (hit !== undefined) return hit
    const direct = String(row.data['col_status'] ?? '').trim()
    if (STATUS_EMOJIS.has(direct)) { cache.set(row, direct); return direct }
    let found = ''
    for (const c of cols) {
      const v = String(row.data[c.key] ?? '').trim()
      if (STATUS_EMOJIS.has(v)) { found = v; break }
    }
    cache.set(row, found)
    return found
  }

  function rowStyle(row: Row): React.CSSProperties {
    const s = rowStatusOf(row)
    const base: React.CSSProperties = {}
    if (s === '✅') base.backgroundColor = '#c6efce'
    if (s === '❌') { base.color = '#dc2626'; base.fontWeight = 700 }
    if (s === '🟢') { base.color = '#1d4ed8'; base.fontWeight = 600 }
    return base
  }

  function cellStyle(row: Row, colKey: string): React.CSSProperties {
    const s = rowStatusOf(row)
    if (s) return {}
    const styles = (row.data.__styles || {}) as Record<string, any>
    const st = styles[colKey]
    const base: React.CSSProperties = {}
    if (st?.bg) base.backgroundColor = st.bg
    if (st?.font) base.color = st.font
    return base
  }

  function displayValue(key: string, v: any) {
    if (typeof v !== 'string' || !v.trim()) return v ?? ''
    // 年份只按列设置，未开启的日期列始终隐藏年份（单/双位月日都能识别）
    const showColumnYear = yearCols[key] === true
    const cache = displayCacheRef.current
    const cacheKey = `${showColumnYear ? '1' : '0'}|${key}|${v}`
    const cached = cache.get(cacheKey)
    if (cached !== undefined) return cached
    let out: string = v
    const text = v.trim()
    const p = parseDate(text)
    if (p && p.d != null && /^\s*\d{1,4}\s*[\/\-年月.]/.test(text)) {
      const mm = String(p.mo).padStart(2, '0')
      const dd = String(p.d).padStart(2, '0')
      out = showColumnYear ? `${p.y}/${mm}/${dd}` : `${mm}/${dd}`
    }
    if (cache.size > 8000) cache.clear()
    cache.set(cacheKey, out)
    return out
  }

  // 统一筛选判定；skipKey 用于“该列自身筛选不参与”的场景
  function passesFilters(r: Row, skipKey?: string) {
    if (r.data.__deleted || r.data.__summary || r.data.__empty) return false
    // 正在录入的空白行（负数临时行）不受查找/筛选条件影响，始终显示：
    // 否则在查找或筛选状态下填这一行时，内容一不符合条件行就被收起，看起来就是“闪一下、内容没了”
    if (r.id < 0) return true
    if (query && !cols.some(c => String(r.data[c.key] ?? '').toLowerCase().includes(query.toLowerCase()))) return false
    for (const [k, text] of Object.entries(filterQuery)) {
      if (k === skipKey) continue
      const needle = String(text || '').trim().toLowerCase()
      if (!needle) continue
      if (!String(r.data[k] ?? '').toLowerCase().includes(needle)) return false
    }
    for (const [k, set] of Object.entries(filters)) {
      if (k === skipKey) continue
      if (set.size === 0) continue
      const col = cols.find(c => c.key === k)
      const val = String(r.data[k] ?? '').trim()
      const isDate = col && /日期|时间|出生|生日|下款|结束|收款|还款|期限|年份/.test(col.label)
      if (isDate) {
        if (!set.has(normDateStr(val))) return false
      } else {
        const matched = Array.from(set).some(sv => (sv === '(空)' ? '' : sv) === val)
        if (!matched) return false
      }
    }
    if (colorCol && (colorBg.size > 0 || colorFont.size > 0)) {
      const styles = (r.data.__styles || {}) as Record<string, any>
      const st = styles[colorCol]
      const matchBg = (color: string) => {
        const target = color === '__none__' ? '__none__' : normColor(color)
        if (normColor(st?.bg) === target) return true
        return rowStatusOf(r) === '✅' && target === '#C6EFCE'
      }
      const matchFont = (color: string) => {
        const target = color === '__none__' ? '__none__' : normColor(color)
        // 未设置字体颜色时默认就是黑色，选黑色也要能匹配到
        const effective = st?.font ? normColor(st.font) : '#000000'
        if (target === '__none__') return !st?.font
        if (effective === target) return true
        const stt = rowStatusOf(r)
        if (stt === '❌' && target === '#DC2626') return true
        if (stt === '🟢' && target === '#1D4ED8') return true
        return false
      }
      if (colorBg.size > 0 && !Array.from(colorBg).some(matchBg)) return false
      if (colorFont.size > 0 && !Array.from(colorFont).some(matchFont)) return false
    }
    return true
  }

  // 候选值只统计“除本列筛选外”仍存在的数据，避免出现当前视图里根本不存在的无关内容
  const openColRows = useMemo(() => {
    if (!openCol) return [] as Row[]
    return rows.filter(r => passesFilters(r, openCol))
  }, [rows, openCol, query, filters, filterQuery, colorBg, colorFont, colorCol, cols])

  const openColValues = useMemo(() => {
    const list: Array<{ value: string; count: number }> = []
    if (!openCol) return list
    const map = new Map<string, number>()
    let emptyCount = 0
    openColRows.forEach(r => {
      const raw = r.data[openCol]
      if (raw === null || raw === undefined || typeof raw === 'object') { emptyCount += 1; return }
      const text = String(raw).trim()
      if (!text) { emptyCount += 1; return }
      map.set(text, (map.get(text) || 0) + 1)
    })
    Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'zh-CN', { numeric: true }))
      .forEach(([value, count]) => list.push({ value, count }))
    if (emptyCount) list.unshift({ value: '', count: emptyCount })
    return list
  }, [openColRows, openCol])

  // 筛选结果缓存：上表有上万行，筛选条件不变时每行结果直接复用，只有内容变化的行才重新判断
  const filterSig = useMemo(() => JSON.stringify({
    q: query,
    f: Object.keys(filters).sort().map(k => [k, Array.from(filters[k] || []).sort()]),
    fq: filterQuery,
    bg: Array.from(colorBg).sort(),
    ft: Array.from(colorFont).sort(),
    cc: colorCol,
    ct: condText,
    cm: condMode,
  }), [query, filters, filterQuery, colorBg, colorFont, colorCol, condText, condMode])

  // 筛选条件一变（顶部查找、按列按内容筛选、颜色/条件筛选）就把视图滚到最后一行结果
  const lastFilterSigRef = useRef(filterSig)
  useEffect(() => {
    if (lastFilterSigRef.current === filterSig) return
    lastFilterSigRef.current = filterSig
    const hasFilter = Boolean(query.trim()) || Object.keys(filters).length > 0 || Object.keys(filterQuery).length > 0
      || colorBg.size > 0 || colorFont.size > 0 || Boolean(condText.trim())
    if (hasFilter) scrollViewToLast()
    else scrollViewToTop()
  }, [filterSig])

  const displayed = useMemo(() => {
    if (passCacheRef.current.sig !== filterSig) passCacheRef.current = { sig: filterSig, map: new WeakMap() }
    const cache = passCacheRef.current.map
    const pass = (r: Row) => {
      const hit = cache.get(r)
      if (hit !== undefined) return hit
      const ok = passesFilters(r)
      cache.set(r, ok)
      return ok
    }
    // 刚在空白行新录入的行临时保留显示，避免被当前筛选条件立即隐藏而被认为“内容消失”
    // 查找关键字一变，上一轮留下的“优先显示”登记立即作废（这里同步判断，不依赖 effect，
    // 否则换名字后的第一帧还会把上一轮粘贴/编辑过的行闪出来）
    const pinsValid = pinsQueryRef.current === query
    if (!pinsValid) {
      pinsQueryRef.current = query
      // 换了查找词：上一轮登记过的“刚录入行”立即作废，避免旧行被闪出来
      lockedRowsRef.current.clear()
      remoteNewRowsRef.current.clear()
    }
    let list = rows.filter(r => {
      if (r.data.__deleted || r.data.__summary || r.data.__empty) return false
      // 本机刚录入并建好的行（60 秒内）在查找状态下也保留显示：
      // 否则在查找框里填空白行时，行一建好就因为不匹配查找词被立刻收起，看起来就是“闪一下、内容没了”
      const lockedUntil = lockedRowsRef.current.get(r.id)
      if (lockedUntil && Date.now() < lockedUntil) return true
      // 别人刚新录入的行（60 秒内）：查找/筛选状态下也临时显示，
      // 否则用户刚填的一行在管理员那边看不到，看起来就是“没同步、闪一下没了”
      const remoteUntil = remoteNewRowsRef.current.get(r.id)
      if (remoteUntil && Date.now() < remoteUntil) return true
      if (query.trim()) return pass(r)
      return (pinsValid && pinnedIds.has(r.id)) || pass(r)
    })
    if (sortCol) {
      const col = cols.find(c => c.key === sortCol)
      const isDate = col && /日期|时间|出生|生日|下款|结束|收款|还款|期限|年份/.test(col.label)
      const dir = sortDir === 'desc' ? -1 : 1
      list = [...list].sort((a, b) => {
        const av = a.data[sortCol]
        const bv = b.data[sortCol]
        if (isDate) return (dateSortKey(av) - dateSortKey(bv)) * dir
        const an = toNum(av)
        const bn = toNum(bv)
        if (an !== null && bn !== null) return (an - bn) * dir
        return String(av ?? '').localeCompare(String(bv ?? '')) * dir
      })
    }
    // 正在编辑的行即使被筛选条件排除也要保留显示，避免输入时行突然消失
    const editingRowId = editingCellRef.current?.rowId
    if (editingRowId != null && !list.some(r => r.id === editingRowId)) {
      const editingRow = rows.find(r => r.id === editingRowId)
      // 已删除的行不能再因为“正在编辑”被塞回列表
      if (editingRow && !editingRow.data.__deleted && !editingRow.data.__summary && !editingRow.data.__empty) {
        // 按它在原表中的位置插回去，不要挪到表格最上面，否则编辑时行会跳来跳去
        let insertAt = list.length
        if (!sortCol) {
          const idSet = new Set(list.map(r => r.id))
          const originIdx = rows.indexOf(editingRow)
          for (let i = originIdx + 1; i < rows.length; i++) {
            if (idSet.has(rows[i].id)) { insertAt = list.findIndex(r => r.id === rows[i].id); break }
          }
        }
        list = [...list.slice(0, insertAt), editingRow, ...list.slice(insertAt)]
      }
    }
    return list
  }, [rows, filterSig, query, filters, filterQuery, colorBg, colorFont, cols, colorCol, sortCol, sortDir, pinnedIds])

  // 始终保存“当前筛选结果”的行数，滚动到“最后一行有内容”的位置时要用
  const displayedCountRef = useRef(0)
  displayedCountRef.current = displayed.length

  // 用户主动改变筛选条件后，取消临时保留显示
  useEffect(() => {
    setPinnedIds(prev => (prev.size ? new Set<number>() : prev))
  }, [query, filters, colorBg, colorFont, condText, condMode, sortCol, sortDir])

  const blankRows: Row[] = useMemo(() => {
    // 空白行的行号接着“真实最后一行”往后排，建行时按这个行号落库，内容就不会跑到别的行
    const base = rows.reduce((m, r) => (r.rowIndex > m ? r.rowIndex : m), 0)
    return Array.from({ length: BLANK_COUNT }).map((_, i) => {
      const id = -(i + 1)
      const pending = pendingBlank[id]
      return {
        id,
        rowIndex: base + i + 1,
        data: { ...Object.fromEntries(cols.map(c => [c.key, ''])), ...(pending || {}) },
        version: 0,
        _blank: true,
      }
    })
  }, [rows, cols, pendingBlank])

  // 列表结构变化（筛选/同步增删行）后，旧的选区索引可能已指向别的行，统一重置到当前选中单元格
  useEffect(() => {
    setRangeSel(prev => {
      if (!prev) return prev
      const rIdx = selectedRow != null ? allRows.findIndex(r => r.id === selectedRow) : -1
      const cIdx = selectedCol ? cols.findIndex(c => c.key === selectedCol) : -1
      if (rIdx < 0 || cIdx < 0) return null
      const single = { rowA: rIdx, rowB: rIdx, colA: cIdx, colB: cIdx }
      if (prev.rowA === rIdx && prev.rowB === rIdx && prev.colA === cIdx && prev.colB === cIdx) return prev
      if (prev.rowA !== prev.rowB || prev.colA !== prev.colB) return single
      return single
    })
  }, [displayed.length, selectedRow, selectedCol])

  const allRows = [...displayed, ...blankRows]
  const totalH = allRows.length * ROW_H
  // 筛选/删除后行数变少时，原来的 scrollTop 可能已经超出内容高度，会导致整张表渲染为空（看起来“空白了”）
  const maxScroll = Math.max(0, totalH - viewH)
  const scrollPos = Math.min(Math.max(0, scrollTop), maxScroll)
  const start = Math.max(0, Math.min(allRows.length - 1, Math.floor(scrollPos / ROW_H) - 8))
  const end = Math.max(start, Math.min(allRows.length - 1, Math.ceil((scrollPos + viewH) / ROW_H) + 8))
  const visible = allRows.slice(start, end + 1)

  // 行数变少（删除/筛选/远端同步）后把滚动位置收回到有效范围内。只在超出内容时收敛，不主动跳回顶部，避免滚动时被弹回表头
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const max = Math.max(0, allRows.length * ROW_H - el.clientHeight)
    if (el.scrollTop > max + 1) {
      restoringScrollRef.current = true
      el.scrollTop = max
      setScrollTop(max)
      requestAnimationFrame(() => { restoringScrollRef.current = false })
    }
  }, [allRows.length, viewH])

  const columnColors = useMemo(() => {
    const bgSet = new Set<string>()
    const fontSet = new Set<string>()
    if (!openCol) return { bg: [] as string[], font: [] as string[] }
    rows.forEach(r => {
      if (r.data.__deleted || r.data.__summary || r.data.__empty) return
      const styles = (r.data.__styles || {}) as Record<string, any>
      const st = openCol ? styles[openCol] : undefined
      const list = openCol ? [st] : Object.values(styles)
      list.forEach((s: any) => {
        const bg = normColor(s?.bg)
        const ft = normColor(s?.font)
        if (bg && bg !== '__none__') bgSet.add(bg)
        if (ft && ft !== '__none__') fontSet.add(ft)
      })
      const stt = rowStatusOf(r)
      if (stt === '✅') bgSet.add('#C6EFCE')
      if (stt === '❌') fontSet.add('#DC2626')
      if (stt === '🟢') fontSet.add('#1D4ED8')
    })
    return { bg: Array.from(bgSet).sort(), font: Array.from(fontSet).sort() }
  }, [rows, openCol])

  function calcSummary(c: Col) {
    const nums: number[] = []
    let filled = 0
    displayed.forEach(r => {
      const raw = String(r.data[c.key] ?? '').trim()
      if (raw !== '') filled += 1
      const n = toNum(r.data[c.key])
      if (n !== null) nums.push(n)
    })
    // 文本列也显示非空计数；只有整列都是数字时才计算求和与平均值
    const pureNumeric = filled > 0 && nums.length === filled
    const sum = pureNumeric ? nums.reduce((a, b) => a + b, 0) : null
    setSummary({
      label: c.label,
      sum,
      avg: pureNumeric ? sum! / nums.length : null,
      count: filled,
    })
  }

  function fmtNum(v: number | null) {
    if (v == null) return '-'
    if (Math.abs(v) >= 10000) {
      const wan = v / 10000
      return `${Math.floor(wan)}万${Math.round(v - Math.floor(wan) * 10000)}`
    }
    return Number.isInteger(v) ? String(v) : v.toFixed(2)
  }

  async function clearAllRows() {
    if (readOnly) return
    if (!confirm('清除所有数据行内容？表头保留')) return
    const prev = rowsRef.current
    savingRef.current += 1
    try {
      const res = await fetch('/api/rows/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId }),
      })
      const result: any = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(result?.error || '清除失败')
      const undoItem = pushUndoSnapshot(prev)
      undoItem.historyId = Number(result.historyId) || undefined
      if (undoItem.historyId) undoItem.rows = []
      updateRows([])
      setAllSelected(false)
      saveUndoRedoToSession(sheetId, undoStackRef.current, redoStackRef.current)
    } catch (e: any) {
      alert(e?.message || '清除失败')
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  async function deleteSelectedRows() {
    if (readOnly) return
    const targetIds = new Set<number>()
    if (rangeSel) {
      const r1 = Math.min(rangeSel.rowA, rangeSel.rowB)
      const r2 = Math.max(rangeSel.rowA, rangeSel.rowB)
      for (let i = r1; i <= r2; i++) {
        const r = allRows[i]
        if (r && !r._blank) targetIds.add(r.id)
      }
    }
    selectedRows.forEach(id => targetIds.add(id))
    if (selectedRow != null && !selectedRows.size && !rangeSel) {
      const r = rowsRef.current.find(x => x.id === selectedRow)
      if (r && !r._blank) targetIds.add(r.id)
    }
    if (!targetIds.size) return alert('请选择已保存的行')
    if (!confirm(`确定删除选中的 ${targetIds.size} 行？`)) return
    targetIds.forEach(id => localEditAtRef.current.set(id, Date.now()))
    const prev = rowsRef.current
    const undoItem = pushUndoSnapshot(prev)
    const next = prev.map(r => targetIds.has(r.id) ? { ...r, data: { ...r.data, __deleted: true } } : r)
    updateRows(next)
    // 删除的行不能继续留在“新录入临时显示”名单里，否则筛选状态下会残留
    setPinnedIds(prev => {
      if (!Array.from(targetIds).some(id => prev.has(id))) return prev
      const copy = new Set(prev)
      targetIds.forEach(id => copy.delete(id))
      return copy
    })
    await logSheetHistory('delete-rows', prev, next, targetIds, undoItem)
    const updates = next.filter(row => targetIds.has(row.id)).map(row => ({ id: row.id, data: row.data }))
    savingRef.current += 1
    try {
      for (const batch of chunk(updates, 100)) {
        const res = await fetch('/api/rows/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, rows: batch, reason: 'delete-rows' }),
        })
        if (!res.ok) throw new Error('删除保存失败')
      }
    } catch (e: any) {
      alert(e?.message || '删除保存失败')
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
    setSelectedRow(null)
    setSelectedRows(new Set())
    setSelectedCol(null)
    setRangeSel(null)
  }

  async function clearSelectionCells() {
    if (readOnly || !rangeSel) return
    writeSeqRef.current += 1
    const r1 = Math.min(rangeSel.rowA, rangeSel.rowB)
    const r2 = Math.max(rangeSel.rowA, rangeSel.rowB)
    const c1 = Math.min(rangeSel.colA, rangeSel.colB)
    const c2 = Math.max(rangeSel.colA, rangeSel.colB)
    const prev = rowsRef.current
    const undoItem = pushUndoSnapshot(prev)
    const targetIds = new Set<number>()
    for (let ri = r1; ri <= r2; ri++) {
      const r = allRows[ri]
      if (r && !r._blank) targetIds.add(r.id)
    }
    targetIds.forEach(id => localEditAtRef.current.set(id, Date.now()))
    const updates: Array<{ id: number; data: Record<string, any> }> = []
    const nextRows = prev.map(r => {
      if (!targetIds.has(r.id)) return r
      const data = { ...r.data }
      for (let ci = c1; ci <= c2; ci++) {
        const col = cols[ci]
        if (col) { data[col.key] = ''; markLocalCell(r.id, col.key, '') }
      }
      // 整行内容被清空后直接删除该行，不再留下空行占着行号
      if (cols.every(col => String(data[col.key] ?? '').trim() === '')) data.__deleted = true
      else if (data.__deleted) delete data.__deleted
      if (!r._blank) updates.push({ id: r.id, data })
      return { ...r, data }
    })
    updateRows(nextRows)
    await logSheetHistory('clear-cells', prev, nextRows, targetIds, undoItem)
    savingRef.current += 1
    try {
      for (const batch of chunk(updates, 100)) {
        const res = await fetch('/api/rows/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, rows: batch, reason: 'clear-cells' }),
        })
        if (!res.ok) throw new Error('清除保存失败')
      }
    } catch (e: any) {
      alert(e?.message || '清除保存失败，请重试')
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  async function persistCols(nextCols: Col[]) {
    saveColsCache(sheetId, nextCols)
    try {
      await fetch(colsApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ columns: nextCols }),
      })
    } catch {}
  }

  async function addColumn() {
    if (readOnly) return
    if (!selectedCol) return alert('请先点击表头选中一列')
    const countStr = prompt('插入列数量', '1')
    if (!countStr) return
    const count = Math.max(1, Math.min(100, Number(countStr) || 1))
    const idx = cols.findIndex(c => c.key === selectedCol) + 1
    let currentCols = cols
    for (let i = 0; i < count; i++) {
      const label = prompt(`第 ${i + 1} 列列名`, `新列${i + 1}`)
      if (!label) break
      const res = await fetch(columnsApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label, index: idx + i }),
      })
      if (res.ok) {
        const d = await res.json()
        currentCols = normalizeCols(d.columns)
        setCols(currentCols)
      }
    }
    if (isPage && pageId) await persistCols(currentCols)
    else saveColsCache(sheetId, currentCols)
  }

  async function deleteColumn() {
    if (readOnly || !selectedCol) return
    if (!confirm('删除选中列？')) return
    const res = await fetch(`${columnsApi}?key=${encodeURIComponent(selectedCol)}`, { method: 'DELETE' })
    if (res.ok) {
      const d = await res.json()
      const nextCols = normalizeCols(d.columns)
      setCols(nextCols)
      setSelectedCol(null)
      if (isPage && pageId) await persistCols(nextCols)
      else saveColsCache(sheetId, nextCols)
    } else {
      alert('删除列失败')
    }
  }

  async function addRow() {
    if (readOnly) return
    const nStr = prompt('新增行数', '1')
    if (!nStr) return
    const n = Math.max(1, Math.min(1000, Number(nStr) || 1))
    const prev = rowsRef.current
    const created: Row[] = []
    savingRef.current += 1
    try {
      for (let i = 0; i < n; i++) {
        const empty: Record<string, any> = {}
        cols.forEach(c => { empty[c.key] = '' })
        const res = await fetch('/api/rows', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, data: empty }),
        })
        if (res.ok) {
          const { row } = await res.json()
          created.push(row)
        }
      }
      if (created.length) {
        const nextRows = [...rowsRef.current, ...created]
        updateRows(nextRows)
        const undoItem = pushUndoSnapshot(prev)
        await logSheetHistory('add-rows', prev, nextRows, new Set(created.map(row => row.id)), undoItem)
      }
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  async function clearRow(row: Row) {
    if (readOnly || row._blank) return
    writeSeqRef.current += 1
    // 记成本机刚改过：在保存请求回来之前，整表刷新不能把这一行“救回来”
    localEditAtRef.current.set(row.id, Date.now())
    const prev = rowsRef.current
    const undoItem = pushUndoSnapshot(prev)
    const empty: Record<string, any> = {}
    cols.forEach(c => { empty[c.key] = '' })
    // 整行清空后直接删除，避免留下空行占着行号
    empty.__deleted = true
    const nextRows = prev.map(r => r.id === row.id ? { ...r, data: empty } : r)
    updateRows(nextRows)
    savingRef.current += 1
    try {
      await logSheetHistory('clear-row', prev, nextRows, new Set([row.id]), undoItem)
      // 走批量接口（不比对版本号）：以前走单行 PATCH，本机版本号和服务端短暂不一致时会返回
      // “冲突”，而这里又没有兜底，结果就是“本机看着已清除，服务端还是旧内容，管理员一直看到这行”。
      const res = await fetch('/api/rows/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId, rows: [{ id: row.id, data: empty }], reason: 'clear-row' }),
      })
      if (!res.ok) throw new Error('清除保存失败')
    } catch (e: any) {
      alert(e?.message || '清除保存失败，请重试')
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  // 右键“插入今天日期”：只插入 月/日（如 12/29），写成固定文本，以后日期不会变
  async function insertTodayDate() {
    setActionMenu(null)
    if (readOnly) return
    const colKey = selectedColRef.current || cols[0]?.key
    if (!colKey) return
    const now = new Date()
    // 单元格里存完整日期（含年份），跨年后不会出错；菜单按钮上只提示 月/日
    const text = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}`
    const targets: Row[] = []
    if (rangeSel) {
      const r1 = Math.min(rangeSel.rowA, rangeSel.rowB)
      const r2 = Math.max(rangeSel.rowA, rangeSel.rowB)
      for (let i = r1; i <= r2; i++) {
        const row = allRows[i]
        if (row && !row._blank) targets.push(row)
      }
    } else if (selectedRowRef.current != null) {
      const row = allRows.find(item => item.id === selectedRowRef.current)
      if (row && !row._blank) targets.push(row)
    }
    if (!targets.length) return
    writeSeqRef.current += 1
    const prev = rowsRef.current
    const ids = new Set(targets.map(row => row.id))
    const undoItem = pushUndoSnapshot(prev)
    const nextRows = prev.map(row => ids.has(row.id) ? { ...row, data: { ...row.data, [colKey]: text } } : row)
    // 锁住刚插入的日期格子：保存期间回传的旧快照不能把它刷回空白（闪一下）
    ids.forEach(id => { localEditAtRef.current.set(id, Date.now()); markLocalCell(id, colKey, text) })
    updateRows(nextRows)
    setPinnedIds(p => new Set([...p, ...ids]))
    await logSheetHistory('insert-date', prev, nextRows, ids, undoItem)
    savingRef.current += 1
    try {
      const payload = nextRows.filter(row => ids.has(row.id)).map(row => ({ id: row.id, data: row.data }))
      for (const batch of chunk(payload, 100)) {
        await fetch('/api/rows/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, rows: batch, reason: 'insert-date' }),
        })
      }
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  // 右键“下款日期+6 / +7”：读取所选行“下款日期”列已填的日期，往后推 6 / 7 天写进当前单元格。
  // 写入的是固定文本日期（含年份），第二天再打开也不会变。
  async function insertLoanDateOffset(days: number) {
    setActionMenu(null)
    if (readOnly) return
    const colKey = selectedColRef.current || cols[0]?.key
    if (!colKey) return
    // 各用户的表头写法不统一（下款日期 / 下款时间 / 下款 / 放款…），
    // 先按“含下款或放款、且不是金额类”找，再退回严格匹配，避免出现“找不到列”
    const isLoanCol = (c: Col) => {
      const name = String(c.label || c.key || '')
      if (/金额|额度|本金|利息|利率/.test(name)) return false
      return /下款|放款/.test(name)
    }
    const loanCol = cols.find(isLoanCol)
      || cols.find(c => /下款日期|下款时间|放款日期|放款时间/.test(String(c.label || c.key || '')))
    if (!loanCol) { alert('没有找到“下款日期”列'); return }
    const targets: Row[] = []
    if (rangeSel) {
      const r1 = Math.min(rangeSel.rowA, rangeSel.rowB)
      const r2 = Math.max(rangeSel.rowA, rangeSel.rowB)
      for (let i = r1; i <= r2; i++) {
        const row = allRows[i]
        if (row && !row._blank) targets.push(row)
      }
    } else if (selectedRowRef.current != null) {
      const row = allRows.find(item => item.id === selectedRowRef.current)
      if (row && !row._blank) targets.push(row)
    }
    if (!targets.length) return
    const updates = new Map<number, string>()
    for (const row of targets) {
      const p = parseDate(String(row.data[loanCol.key] ?? ''))
      if (!p) continue
      const d = new Date(p.y, p.mo - 1, p.d ?? 1)
      d.setDate(d.getDate() + days)
      updates.set(row.id, `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`)
    }
    if (!updates.size) { alert(`所选行的“${loanCol.label || loanCol.key}”里没有可用的日期`); return }
    writeSeqRef.current += 1
    const prev = rowsRef.current
    const ids = new Set(updates.keys())
    const undoItem = pushUndoSnapshot(prev)
    const nextRows = prev.map(row => ids.has(row.id) ? { ...row, data: { ...row.data, [colKey]: updates.get(row.id)! } } : row)
    // 同上：插入的日期先锁住，旧快照回传时不会把它刷回空白
    updates.forEach((text, id) => { localEditAtRef.current.set(id, Date.now()); markLocalCell(id, colKey, text) })
    updateRows(nextRows)
    setPinnedIds(p => new Set([...p, ...ids]))
    await logSheetHistory('insert-date', prev, nextRows, ids, undoItem)
    savingRef.current += 1
    try {
      const payload = nextRows.filter(row => ids.has(row.id)).map(row => ({ id: row.id, data: row.data }))
      for (const batch of chunk(payload, 100)) {
        await fetch('/api/rows/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, rows: batch, reason: 'insert-date' }),
        })
      }
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  async function applyColor(type: 'font' | 'bg', color: string) {
    if (readOnly) return
    const targetIds = new Set<number>()
    if (rangeSel) {
      const r1 = Math.min(rangeSel.rowA, rangeSel.rowB)
      const r2 = Math.max(rangeSel.rowA, rangeSel.rowB)
      for (let i = r1; i <= r2; i++) {
        const r = allRows[i]
        if (r && !r._blank) targetIds.add(r.id)
      }
    }
    selectedRows.forEach(id => targetIds.add(id))
    if (selectedRow != null) targetIds.add(selectedRow)
    if (!targetIds.size) return
    const prev = rowsRef.current
    const undoItem = pushUndoSnapshot(prev)
    const targetCols = rangeSel
      ? cols.slice(Math.min(rangeSel.colA, rangeSel.colB), Math.max(rangeSel.colA, rangeSel.colB) + 1).map(c => c.key)
      : (selectedCol ? [selectedCol] : cols.map(c => c.key))
    const updates: Array<{ id: number; data: Record<string, any> }> = []
    const nextRows = prev.map(r => {
      if (!targetIds.has(r.id)) return r
      const styles = { ...(r.data.__styles || {}) }
      targetCols.forEach(k => {
        styles[k] = { ...(styles[k] || {}), [type]: color }
      })
      const data = { ...r.data, __styles: styles }
      if (!r._blank) updates.push({ id: r.id, data })
      // 锁住这一行的样式：保存期间回传的旧快照不能把刚选的颜色刷回旧样子（闪一下又变回来）
      markLocalCell(r.id, '__styles', styles)
      return { ...r, data }
    })
    targetIds.forEach(id => localEditAtRef.current.set(id, Date.now()))
    updateRows(nextRows)
    await logSheetHistory('apply-color', prev, nextRows, targetIds, undoItem)
    savingRef.current += 1
    try {
      for (const batch of chunk(updates, 100)) {
        await fetch('/api/rows/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, rows: batch, reason: 'apply-color' }),
        })
      }
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  async function mergeCells() {
    if (!rangeSel || readOnly) return
    const r1 = Math.min(rangeSel.rowA, rangeSel.rowB)
    const r2 = Math.max(rangeSel.rowA, rangeSel.rowB)
    const c1 = Math.min(rangeSel.colA, rangeSel.colB)
    const c2 = Math.max(rangeSel.colA, rangeSel.colB)
    if (r1 === r2 && c1 === c2) return alert('请先拖选多个单元格')
    const selectedRows = allRows.slice(r1, r2 + 1)
    const anchorCol = cols[c1]
    if (!selectedRows.length || !anchorCol) return
    // 只有区域内有内容时才允许合并，避免多选空白单元格时凭空新增空行
    const hasContent = selectedRows.some(sel => {
      for (let ci = c1; ci <= c2; ci++) {
        const col = cols[ci]
        if (col && String(sel.data[col.key] ?? '').trim() !== '') return true
      }
      return false
    })
    if (!hasContent) return alert('所选区域没有内容，无法合并单元格')

    const prev = rowsRef.current
    const undoItem = pushUndoSnapshot(prev)
    const nextRows: Row[] = [...prev]
    const existingIds = new Set(prev.map(row => row.id))
    let nextRowIndex = prev.reduce((max, row) => Math.max(max, row.rowIndex), 0) + 1
    let tempId = -Date.now()
    const rowsToMerge = selectedRows.map((selected, offset) => {
      if (!selected._blank && existingIds.has(selected.id)) return selected
      const created: Row = {
        id: tempId--,
        rowIndex: nextRowIndex++,
        data: { ...selected.data },
        version: 0,
      }
      // 空白行转真实行时插回原可视位置，保证合并范围与渲染坐标一致
      const at = Math.min(r1 + offset, nextRows.length)
      nextRows.splice(at, 0, created)
      return created
    })
    const rowPositions = new Map(nextRows.map((row, index) => [row.id, index]))

    const mergedText: string[] = []
    rowsToMerge.forEach(row => {
      for (let ci = c1; ci <= c2; ci++) {
        const col = cols[ci]
        const value = col ? String(row.data[col.key] ?? '').trim() : ''
        if (value) mergedText.push(value)
      }
    })
    const anchor = rowsToMerge[0]
    const merge = { r1, c1, r2, c2, rowId: anchor.id, colKey: anchorCol.key }
    const updates = rowsToMerge.map((row, idx) => {
      const nextData = { ...row.data, __merge: merge }
      for (let ci = c1; ci <= c2; ci++) {
        const col = cols[ci]
        if (col && !(idx === 0 && ci === c1)) nextData[col.key] = ''
      }
      if (idx === 0) nextData[anchorCol.key] = mergedText.join(' ')
      return { row, nextData }
    })
    updates.forEach(update => {
      const index = rowPositions.get(update.row.id)
      if (index !== undefined) nextRows[index] = { ...nextRows[index], data: update.nextData }
    })
    updateRows(nextRows)

    const affected = new Set(updates.filter(update => update.row.id > 0).map(update => update.row.id))
    const payload = updates.map(update => ({
      id: update.row.id > 0 ? update.row.id : null,
      data: update.nextData,
      ...(update.row.id < 0 ? { tempId: update.row.id } : {}),
    }))

    savingRef.current += 1
    try {
      for (const batch of chunk(payload, 100)) {
        const res = await fetch('/api/rows/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, rows: batch, reason: 'merge-cells' }),
        })
        if (!res.ok) {
          const error: any = await res.json().catch(() => ({}))
          throw new Error(error?.error || `合并保存失败（${res.status}）`)
        }
        const result: any = await res.json().catch(() => ({}))
        const savedRows: Row[] = Array.isArray(result.rows) ? result.rows : []
        const replacements = new Map<number, Row>()
        batch.forEach((item, index) => {
          if (item.tempId !== undefined && savedRows[index]) replacements.set(item.tempId, savedRows[index])
        })
        if (replacements.size) {
          replacements.forEach(row => affected.add(row.id))
          updateRows(rowsRef.current.map(row => replacements.get(row.id) || row))
        }
      }
      // 等空白行取得真实 ID 后再记历史，空选区也可以正常撤销和恢复合并
      await logSheetHistory('merge-cells', prev, rowsRef.current, affected, undoItem)
    } catch (e: any) {
      updateRows(prev)
      alert(e?.message || '合并保存失败，请重试')
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  async function unmergeCells() {
    if (readOnly) return
    let r1: number
    let r2: number
    let c1: number
    let c2: number
    if (rangeSel) {
      r1 = Math.min(rangeSel.rowA, rangeSel.rowB)
      r2 = Math.max(rangeSel.rowA, rangeSel.rowB)
      c1 = Math.min(rangeSel.colA, rangeSel.colB)
      c2 = Math.max(rangeSel.colA, rangeSel.colB)
    } else if (selectedRow != null) {
      const index = allRows.findIndex(row => row.id === selectedRow)
      if (index < 0) return alert('请先选中合并单元格')
      r1 = index
      r2 = index
      if (selectedCol) {
        c1 = cols.findIndex(col => col.key === selectedCol)
        c2 = c1
      } else {
        c1 = 0
        c2 = cols.length - 1
      }
    } else {
      return alert('请先选中合并单元格')
    }

    // 合并信息记录在合并区域内每一行上，取与选区相交的全部合并块
    const removeKeys = new Set<string>()
    const collect = (merge: any) => {
      if (!merge || typeof merge !== 'object' || merge.r1 == null) return
      const mr1 = Number(merge.r1)
      const mc1 = Number(merge.c1)
      const mr2 = Number(merge.r2)
      const mc2 = Number(merge.c2)
      if ([mr1, mc1, mr2, mc2].some(n => !Number.isFinite(n))) return
      const intersects = !(mr2 < r1 || mr1 > r2 || mc2 < c1 || mc1 > c2)
      if (intersects) removeKeys.add(`${mr1}:${mc1}:${mr2}:${mc2}`)
    }
    for (let ri = r1; ri <= r2; ri++) {
      const row = allRows[ri]
      if (row) collect(row.data?.__merge)
    }
    if (!removeKeys.size) return alert('当前选区没有可取消的合并')

    const prev = rowsRef.current
    const undoItem = pushUndoSnapshot(prev)
    const updates: Array<{ id: number; data: Record<string, any> }> = []
    const nextRows = prev.map(row => {
      const merge: any = row.data?.__merge
      if (!merge || typeof merge !== 'object') return row
      const key = `${Number(merge.r1)}:${Number(merge.c1)}:${Number(merge.r2)}:${Number(merge.c2)}`
      if (!removeKeys.has(key)) return row
      const nextData = { ...row.data }
      delete nextData.__merge
      if (!row._blank && row.id > 0) updates.push({ id: row.id, data: nextData })
      return { ...row, data: nextData }
    })

    updateRows(nextRows)
    const affected = new Set(updates.map(update => update.id))
    void logSheetHistory('unmerge-cells', prev, nextRows, affected, undoItem)

    if (!updates.length) return
    savingRef.current += 1
    try {
      for (const batch of chunk(updates, 100)) {
        const res = await fetch('/api/rows/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, rows: batch, reason: 'unmerge-cells' }),
        })
        if (!res.ok) {
          const error: any = await res.json().catch(() => ({}))
          updateRows(prev)
          alert(error?.error || '取消合并保存失败，请重试')
          return
        }
      }
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  async function openHistory(showPanel = true) {
    const since = Date.now() - 1000 * 60 * 60 * 24 * 180
    const res = await fetch(`/api/history?table=ExcelSheet&recordId=${sheetId}&limit=500`, { cache: 'no-store' })
    const data = res.ok ? await res.json().catch(() => ({})) : {}
    let list = Array.isArray(data.list) ? data.list : []
    list = list.filter((h: any) => new Date(h.changedAt).getTime() >= since)
    list.sort((a: any, b: any) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime())
    if (list[0]?.id) historyVersionRef.current = Math.max(historyVersionRef.current, Number(list[0].id))
    setHistory(list)
    if (showPanel) setHistoryOpen(true)
  }

  async function restoreHistory(rowId: number, historyId: number, tableName = 'ExcelSheet') {
    if (readOnly || !confirm('确定恢复到这条历史？')) return
    const prev = rowsRef.current
    savingRef.current += 1
    try {
      const res = await fetch('/api/history/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tableName, recordId: rowId, historyId }),
    })
    const result: any = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(result?.error || `请求失败（${res.status}）`)
    const undoItem = pushUndoSnapshot(prev)
    undoItem.historyId = Number(result.historyId) || (result.replaceAll ? historyId : undefined)
    if (undoItem.historyId) undoItem.rows = []
    applyHistoryResult(result)
    saveUndoRedoToSession(sheetId, undoStackRef.current, redoStackRef.current)
    setHistoryOpen(false)
    } catch (e: any) {
      alert('恢复失败：' + (e?.message || '请重试'))
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }


  function startResize(key: string, e: React.MouseEvent) {
    e.preventDefault()
    const startX = e.clientX
    const col = cols.find(c => c.key === key)
    const startW = col?.width || 100
    let latest = cols
    function onMove(ev: MouseEvent) {
      const w = Math.max(40, startW + ev.clientX - startX)
      latest = cols.map(c => c.key === key ? { ...c, width: w } : c)
      setCols(latest)
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      saveColsCache(sheetId, latest)
      fetch(colsApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ columns: latest }),
      }).catch(() => {})
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const filterValues = openColValues.filter(item => !searchFilter || item.value.includes(searchFilter))
  const allFilterValues = openColValues.filter(item => item.value !== '').map(item => item.value)
  const isDateCol = (c: Col) => /日期|时间|出生|生日|下款|结束|收款|还款|期限|年份/.test(c.label)
  const colFiltered = (c: Col) =>
    (filters[c.key]?.size || 0) > 0 ||
    Boolean((filterQuery[c.key] || '').trim()) ||
    (colorCol === c.key && (colorBg.size > 0 || colorFont.size > 0))

  // 真实数据行数（排除空白虚拟行）。必须用 useMemo：
  // 之前直接在 JSX 里 filter 上万行，每次渲染（包括每敲一个字符）都跑一遍，输入就卡、看着像闪
  const realRowCount = useMemo(() => {
    let n = 0
    for (const r of rows) if (!r._blank) n += 1
    return n
  }, [rows])

  const dateGroups = useMemo(() => {
    if (!openCol) return {}
    const map: Record<number, Record<number, Record<number, number>>> = {}
    rows.forEach(r => {
      if (r.data.__deleted || r.data.__summary || r.data.__empty) return
      const p = parseDate(String(r.data[openCol] ?? ''))
      if (!p) return
      map[p.y] = map[p.y] || {}
      map[p.y][p.mo] = map[p.y][p.mo] || {}
      const dKey = p.d ?? 0
      map[p.y][p.mo][dKey] = (map[p.y][p.mo][dKey] || 0) + 1
    })
    return map
  }, [rows, openCol])

  const dateYears = useMemo(() => Object.keys(dateGroups).map(Number).sort((a, b) => a - b), [dateGroups])

  function setDateFilterSet(key: string, vals: string[], checked: boolean) {
    setFilters(f => {
      const set = new Set(f[key] || [])
      vals.forEach(v => checked ? set.add(v) : set.delete(v))
      return { ...f, [key]: set }
    })
  }

  function toggleExpand(key: string) {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // 查找/筛选后把视图滚到“最后一行有内容的行”，并在下方留出 3 行空白行
  function scrollViewToLast() {
    const toLast = () => {
      const el = boxRef.current
      if (!el) return
      const max = Math.max(0, el.scrollHeight - el.clientHeight)
      // 表头高 40；内容行数 × 行高 = 内容底部；再往下留 10 行空白行
      const contentBottom = 40 + (displayedCountRef.current + 10) * ROW_H
      const target = Math.max(0, Math.min(max, contentBottom - el.clientHeight))
      el.scrollTop = target
      setScrollTop(target)
    }
    toLast()
    requestAnimationFrame(toLast)
    // 结果行数变化后浏览器可能又调整一次位置，这里补两次
    window.setTimeout(toLast, 90)
    window.setTimeout(toLast, 300)
  }

  function scrollViewToTop() {
    setScrollTop(0)
    const toTop = () => { if (boxRef.current) boxRef.current.scrollTop = 0 }
    toTop()
    requestAnimationFrame(toTop)
  }

  function handleQueryChange(value: string) {
    setQuery(value)
    scrollViewToLast()
    if (!value.trim()) return
    // 全局查找针对全部数据，输入时自动取消可能遮挡结果的筛选
    setFilters({})
    setFilterQuery({})
    setColorBg(new Set())
    setColorFont(new Set())
    setColorCol(null)
    setCondText('')
    setSearchFilter('')
    setSortCol(null)
    setSortDir('asc')
    setOpenCol(null)
  }

  function clearAllFilters() {
    scrollViewToTop()
    setFilters({})
    setFilterQuery({})
    setColorBg(new Set())
    setColorFont(new Set())
    setColorCol(null)
    setQuery('')
    setSearchFilter('')
    setCondText('')
    setOpenCol(null)
    setSortCol(null)
    setSortDir('asc')
  }

  // 编辑结束后把焦点交回单元格输入代理（没有代理时给回表格），下一次键入从第一个字母就进入输入框
  function focusCellSurface() {
    window.setTimeout(() => {
      // 先按“当前选中的那一格”去找输入框：captureRef 是所有输入框共用的，
      // 旧输入框卸载后它会被置空，这时只聚焦容器的话，接下来打的第一个字母就没有输入框接收
      const rowId = selectedRowRef.current
      const colKey = selectedColRef.current
      const el = (rowId != null && colKey
        ? rootRef.current?.querySelector(`input[data-row-id="${rowId}"][data-col-key="${colKey}"]`)
        : null) as HTMLInputElement | null
      if (el) { el.focus({ preventScroll: true }); return }
      const capture = captureRef.current
      // 禁止浏览器为了让焦点元素可见而自动滚动，否则提交后视图会跳、看着像闪一下
      if (capture) capture.focus({ preventScroll: true })
      else rootRef.current?.focus({ preventScroll: true })
    }, 0)
  }

  // 选区同时写 state 与 ref：后面所有异步回调都用 ref 判断“用户现在到底选着哪一格”，
  // 避免保存返回时把已经点到别处的选区又抢回上一格（表现为“闪烁一下又跳回去”）
  function applySelection(rowId: number | null, colKey: string | null) {
    selectedRowRef.current = rowId
    selectedColRef.current = colKey
    setSelectedRow(rowId)
    setSelectedCol(colKey)
  }

  // 当前选中的行对象：临时行可能已经换成真实行，这里按映射 + 兜底两种 id 都找一遍，
  // 避免“明明选中了单元格，删除键却提示找不到行”而不生效
  function currentSelectedRow(): Row | undefined {
    const id = selectedRowRef.current
    if (id == null) return undefined
    const realId = tempToRealRef.current.get(id)
    return allRows.find(r => r.id === (realId ?? id)) || allRows.find(r => r.id === id)
  }

  // 正在编辑的内容实时推给别人（管理员也能看到用户当前输入到哪），节流 100ms
  function pushDraft(rowId: number, colKey: string, value: string, immediate = false) {
    const send = () => {
      void fetch(`/api/sheets/${sheetId}/drafts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rowId, colKey, value }),
      }).catch(() => {})
    }
    if (immediate) {
      if (draftTimerRef.current) { clearTimeout(draftTimerRef.current); draftTimerRef.current = null }
      send()
      return
    }
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    draftTimerRef.current = setTimeout(() => {
      draftTimerRef.current = null
      send()
    }, 100)
  }

  // 兜底：编辑过程中每 0.7 秒把输入框里的真实内容推一次。即使输入法组合把 onChange 拦住了，
  // 正在查看的管理员也能实时看到“正在输入”的文字
  useEffect(() => {
    if (!editingCell) return
    const { rowId, colKey } = editingCell
    const timer = setInterval(() => {
      if (editingCellRef.current?.rowId !== rowId) return
      const row = rowsRef.current.find(r => r.id === rowId)
      if (!row) return
      const el = rootRef.current?.querySelector(
        `input[data-row-id="${rowId}"][data-col-key="${colKey}"]`,
      ) as HTMLInputElement | null
      const value = el?.value ?? ''
      if (!value || value === lastSentDraftRef.current) return
      lastSentDraftRef.current = value
      pushDraft(draftRowId(row), colKey, value, true)
    }, 700)
    return () => clearInterval(timer)
  }, [editingCell, sheetId])

  // 空白行变成临时行后输入框是新节点：渲染完把刚输入的字补回去，避免“首字被吃掉”
  useLayoutEffect(() => {
    const pending = pendingInputRef.current
    if (!pending) return
    pendingInputRef.current = null
    const el = rootRef.current?.querySelector(
      `input[data-row-id="${pending.rowId}"][data-col-key="${pending.colKey}"]`,
    ) as HTMLInputElement | null
    if (!el) return
    if (el.value !== pending.value) el.value = pending.value
    el.focus({ preventScroll: true })
    try { el.setSelectionRange(el.value.length, el.value.length) } catch {}
  }, [editingCell])

  // 编辑结束后清空输入框：放在 layout effect 里，此时输入框已经透明，清空不会再闪一下；
  // 下一次直接输入时不会把上一次的内容接在后面
  const lastEditedCellRef = useRef<{ rowId: number; colKey: string } | null>(null)
  useLayoutEffect(() => {
    if (editingCell) { lastEditedCellRef.current = editingCell; return }
    editValueRef.current = ''
    const last = lastEditedCellRef.current
    lastEditedCellRef.current = null
    if (!last) return
    // 只清“刚才编辑的那一格”的输入框：所有格子共用 captureRef，以前清的是最后挂载的那个输入框，
    // 快速换格时会把刚选中、已经开始打字的下一格清空，表现就是“字闪一下就没了”
    const el = rootRef.current?.querySelector(
      `input[data-row-id="${last.rowId}"][data-col-key="${last.colKey}"]`,
    ) as HTMLInputElement | null
    if (el && el.value) el.value = ''
  }, [editingCell])

  // 提交/取消编辑后清掉这条草稿，别人就不会一直看到“编辑中”的旧文字
  // “编辑中内容”同步用的行标识：真实行用 id；还没建行的空白行用行号换算出负数，
  // 别人的空白行按同样的行号就能对上，所以新加的行边打字也能实时看到
  function draftRowId(row: { id: number; rowIndex: number }) {
    return row.id > 0 ? row.id : -(1000 + row.rowIndex)
  }

  function draftKeyOf(row: { id: number; rowIndex: number }, colKey: string) {
    return `${draftRowId(row)}:${colKey}`
  }

  function clearDraft(rowId: number, colKey: string) {
    if (draftTimerRef.current) { clearTimeout(draftTimerRef.current); draftTimerRef.current = null }
    const row = rowsRef.current.find(r => r.id === rowId)
    void fetch(`/api/sheets/${sheetId}/drafts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rowId: row ? draftRowId(row) : rowId, colKey, value: '' }),
    }).catch(() => {})
  }

  function startCellEdit(row: Row, colKey: string, initial?: string) {
    if (readOnly) return
    // 正在编辑的这行从这里开始就“置顶显示”：
    // 有查找/筛选条件时，编辑后这一行可能不再匹配条件而被筛掉（文字先变空），
    // 等实时同步把它拉回来又出现——这就是“先变空再出现”的闪烁。从这里固定住就不会再消失。
    setPinnedIds(prev => {
      if (prev.has(row.id)) return prev
      const s = new Set(prev)
      s.add(row.id)
      return s
    })
    // 空白行：先把它变成列表里的一条临时行（id、行号都固定），输入过程中编辑框不会重挂载，
    // 也就不会出现“刚打一个字就闪一下、已输入的内容消失”的问题
    let target = row
    if (row._blank && !row._temp) {
      const tempRow: Row = {
        id: nextTempRowId(),
        rowIndex: row.rowIndex,
        data: { ...row.data },
        version: 0,
        _blank: true,
        _temp: true,
        _renderKey: undefined,
      }
      tempRow._renderKey = tempRow.id
      updateRows([...rowsRef.current, tempRow].sort((a, b) => a.rowIndex - b.rowIndex))
      setPinnedIds(prev => {
        const s = new Set(prev)
        s.add(tempRow.id)
        return s
      })
      target = tempRow
      applySelection(tempRow.id, colKey)
    }
    editingCellRef.current = { rowId: target.id, colKey }
    setEditingCell({ rowId: target.id, colKey })
    editValueRef.current = initial ?? String(target.data[colKey] ?? '')
    setEditValue(initial ?? String(target.data[colKey] ?? ''))
    lastSentDraftRef.current = ''
    // 编辑框就是选中单元格上那个输入框（不重新创建）：把当前内容/首个字符放进去并聚焦，进入编辑时不会闪
    const inputEl = rootRef.current?.querySelector(
      `input[data-row-id="${target.id}"][data-col-key="${colKey}"]`,
    ) as HTMLInputElement | null
    if (inputEl) {
      const want = initial ?? String(target.data[colKey] ?? '')
      if (inputEl.value !== want) inputEl.value = want
      if (document.activeElement !== inputEl) inputEl.focus({ preventScroll: true })
    } else {
      // 空白行刚变成临时行，输入框还没渲染出来：记下内容，等渲染完再补进新输入框，
      // 否则刚敲的第一个字符会丢
      pendingInputRef.current = { rowId: target.id, colKey, value: initial ?? String(target.data[colKey] ?? '') }
    }
  }

  // 撤销本次空白行编辑：把临时行从列表里移除，不留空行（真实行不受影响）
  function dropTempRow(rowId: number) {
    const target = rowsRef.current.find(r => r.id === rowId)
    if (!target?._temp) return
    updateRows(rowsRef.current.filter(r => r.id !== rowId))
    setPinnedIds(prev => {
      if (!prev.has(rowId)) return prev
      const s = new Set(prev)
      s.delete(rowId)
      return s
    })
    if (selectedRowRef.current === rowId) applySelection(null, null)
  }

  function commitCellEdit() {
    if (!editingCell) return
    // 拼音输入法组合过程中 editValue 可能是旧值，直接取输入框里的真实内容
    const inputEl = rootRef.current?.querySelector(
      `input[data-row-id="${editingCell.rowId}"][data-col-key="${editingCell.colKey}"]`,
    ) as HTMLInputElement | null
    // 取值的优先级：输入框里的真实内容 → 输入过程中缓存的 ref → 状态值。
    // 快速点击切换单元格时，输入框可能还是上一格的节点（值已经被清空），
    // 只读输入框会把内容当空值提交，表现就是“闪一下、内容消失”，所以这里必须有兜底
    const domValue = inputEl ? inputEl.value : ''
    const cached = editValueRef.current || ''
    // 手速快时，点进下一格的那一瞬间按键可能还落在“上一格的输入框”里，
    // 于是编辑框里的内容会落后于真实输入（少最后几个字），提交就丢内容。
    // 谁更长就以谁为准：删除字符时两者是同步的，不会误判。
    // 输入框还在页面上时，就以它的真实内容为准（哪怕是空）——否则“把内容全删掉”会被当成
    // “没取到值”，又把进入编辑时的旧内容（editValue）提交回去，表现就是删除键删不掉最后一个字。
    // 只有在输入框已经不在了（快速换格、节点已卸载）时才退回缓存值。
    const finalValue = inputEl
      ? (cached.length > domValue.length ? cached : domValue)
      : (cached || editValue)
    // 注意：这里不能立刻清空输入框，否则会出现“先变空再显示”的一帧闪烁，
    // 统一在编辑器关闭后的 layout effect 里清（那时输入框已经透明，看不见）
    lastSentDraftRef.current = ''
    // 回车后紧接着的 blur 会再次触发提交，这里加锁避免同一单元格重复保存（空格行会重复建行）
    const cellSig = `${editingCell.rowId}:${editingCell.colKey}:${finalValue}`
    if (commitGuardRef.current === cellSig) {
      editingCellRef.current = null
      setEditingCell(null)
      return
    }
    commitGuardRef.current = cellSig
    window.setTimeout(() => { if (commitGuardRef.current === cellSig) commitGuardRef.current = '' }, 600)
    const cell = editingCell
    editingCellRef.current = null
    setEditingCell(null)
    // 内容已经提交，清掉“编辑中”的草稿，避免别人还看到旧文字
    clearDraft(cell.rowId, cell.colKey)
    {
      // 本机也立刻把这一格的草稿文字去掉，否则自己会看到已提交的格子闪一下蓝字
      const draftRow = rowsRef.current.find(r => r.id === cell.rowId)
      if (draftRow) {
        const dkey = `${draftRowId(draftRow)}:${cell.colKey}`
        setRemoteDrafts(prev => {
          if (!(dkey in prev)) return prev
          const copy = { ...prev }
          delete copy[dkey]
          return copy
        })
      }
    }
    // 编辑结束后把编辑期间缓存的远端改动补上
    window.setTimeout(flushPendingRemote, 60)
    // 临时行可能在建行返回后已被真实行替换：先把 id 换成真实行 id，否则找不到行、内容被丢掉
    const resolvedRowId = tempToRealRef.current.get(cell.rowId) ?? cell.rowId
    const row = rowsRef.current.find(r => r.id === resolvedRowId)
    if (row) {
      // 空白行临时行没有输入内容就撤掉，不新建空行
      if (row._temp && String(finalValue ?? '').trim() === '') {
        dropTempRow(row.id)
        return
      }
      const raw = row.data[cell.colKey] ?? ''
      if (String(raw) !== finalValue) saveCell(row, cell.colKey, finalValue)
    } else {
      // 空白行：只有输入了内容才创建新行
      const blank = allRows.find(r => r.id === resolvedRowId)
      if (blank && String(finalValue ?? '') !== '') saveCell(blank, cell.colKey, finalValue)
    }
  }

  function commitFormulaEdit() {
    if (formulaDraft === null) return
    // 用“开始编辑时记住的那一格”写回，不用当前选区：点其它单元格时选区已经变了
    const target = formulaTargetRef.current
    formulaTargetRef.current = null
    const rowId = target?.rowId ?? selectedRow
    const colKey = target?.colKey ?? selectedCol
    const row = rowId != null ? allRows.find(r => r.id === rowId) : null
    if (row && colKey && String(row.data[colKey] ?? '') !== formulaDraft) {
      void saveCell(row, colKey, formulaDraft)
    }
    setFormulaDraft(null)
  }

  function openActionMenu(x: number, y: number, row: Row, colKey: string | null) {
    // 右键菜单的坐标会在打开时触发选区变化，先把正在编辑的内容提交，避免编辑框留在上一格
    if (editingCellRef.current) commitCellEdit()
    const rowIndex = allRows.findIndex(item => item.id === row.id)
    applySelection(row.id, colKey)
    setAllSelected(false)
    if (colKey) {
      const colIndex = cols.findIndex(col => col.key === colKey)
      setSelectedRows(new Set())
      setRangeSel(rowIndex >= 0 && colIndex >= 0
        ? { rowA: rowIndex, rowB: rowIndex, colA: colIndex, colB: colIndex }
        : null)
    } else {
      setSelectedRows(new Set([row.id]))
      setRangeSel(null)
    }
    setActionMenu({
      x: Math.max(8, Math.min(x, window.innerWidth - 196)),
      y: Math.max(8, Math.min(y, window.innerHeight - 240)),
      rowId: row.id,
      colKey,
    })
  }

  function clearLongPress() {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current)
    longPressTimerRef.current = null
    longPressPointRef.current = null
  }

  function startLongPress(e: React.TouchEvent, row: Row, colKey: string | null) {
    const touch = e.touches[0]
    if (!touch) return
    clearLongPress()
    const point = { x: touch.clientX, y: touch.clientY }
    longPressPointRef.current = point
    longPressTimerRef.current = setTimeout(() => {
      openActionMenu(point.x, point.y, row, colKey)
      navigator.vibrate?.(30)
      clearLongPress()
    }, 550)
  }

  function moveLongPress(e: React.TouchEvent) {
    const start = longPressPointRef.current
    const touch = e.touches[0]
    if (!start || !touch) return
    if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10) clearLongPress()
  }

  async function pasteFromActionMenu() {
    setActionMenu(null)
    let text = ''
    try { text = await navigator.clipboard.readText() } catch {}
    // 读不到系统剪贴板（浏览器限制权限）时，用刚才在表内复制的内容兜底
    if (!text.trim()) {
      const internal = copiedRef.current
      if (internal?.rows?.length) text = internal.rows.map(row => row.join('\t')).join('\n')
    }
    // 剪贴板为空就直接不处理：不再弹输入框打断操作
    if (!text.trim()) return
    if (text) await pasteAtSelection(text)
  }

  function clearFromActionMenu() {
    const target = actionMenu
    setActionMenu(null)
    if (!target || readOnly) return
    const row = allRows.find(item => item.id === target.rowId)
    if (!row) return
    if (target.colKey) void saveCell(row, target.colKey, '')
    else void clearRow(row)
  }

  function openMobileEditor() {
    const target = actionMenu
    setActionMenu(null)
    if (!target || readOnly) return
    const row = allRows.find(item => item.id === target.rowId)
    if (!row) return
    const keys = target.colKey ? [target.colKey] : cols.map(col => col.key)
    setMobileEdit({
      rowId: row.id,
      colKey: target.colKey,
      drafts: Object.fromEntries(keys.map(key => [key, String(row.data[key] ?? '')])),
    })
  }

  async function saveMobileEditor() {
    if (!mobileEdit || readOnly) return
    const row = allRows.find(item => item.id === mobileEdit.rowId)
    if (!row) { setMobileEdit(null); return }
    const changedKeys = Object.keys(mobileEdit.drafts).filter(key => String(row.data[key] ?? '') !== mobileEdit.drafts[key])
    if (!changedKeys.length) { setMobileEdit(null); return }
    const prev = rowsRef.current
    const nextData = { ...row.data }
    changedKeys.forEach(key => { nextData[key] = mobileEdit.drafts[key] })
    // 整行内容被清空后同样直接删除该行，与表内删除保持一致（否则别处还会看到一条空行）
    if (cols.every(col => String(nextData[col.key] ?? '').trim() === '')) nextData.__deleted = true
    else if (nextData.__deleted) delete nextData.__deleted
    savingRef.current += 1
    try {
      if (row._blank) {
        const res = await fetch('/api/rows', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId, data: nextData }),
        })
        const data: any = await res.json().catch(() => ({}))
        if (!res.ok || !data.row) throw new Error(data?.error || '保存失败')
        const nextRows = [...rowsRef.current, data.row]
        updateRows(nextRows)
        const undoItem = pushUndoSnapshot(prev)
        await logSheetHistory('edit-cell', prev, nextRows, new Set([data.row.id]), undoItem)
        if (selectedRowRef.current === row.id) applySelection(data.row.id, selectedColRef.current)
      } else {
        const undoItem = pushUndoSnapshot(prev)
        const nextRows = prev.map(item => item.id === row.id ? { ...item, data: nextData } : item)
        updateRows(nextRows)
        await logSheetHistory('edit-cell', prev, nextRows, new Set([row.id]), undoItem)
        let res = await fetch(`/api/rows/${row.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: nextData, version: row.version }),
        })
        let data: any = await res.json().catch(() => ({}))
        let retry = 0
        while (!res.ok && data?.error === '冲突' && retry < 2) {
          retry += 1
          const latestRes = await fetch(`/api/rows/${row.id}`)
          const latest: any = latestRes.ok ? await latestRes.json().catch(() => ({})) : {}
          const base = latest?.row?.data || {}
          res = await fetch(`/api/rows/${row.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              data: { ...base, ...nextData },
              version: latest?.row?.version ?? row.version,
            }),
          })
          data = await res.json().catch(() => ({}))
        }
        if (!res.ok) throw new Error(data?.error || '保存失败')
        if (data.row) updateRows(rowsRef.current.map(item => item.id === data.row.id ? data.row : item))
      }
      setMobileEdit(null)
    } catch (e: any) {
      alert(e?.message || '修改保存失败，请重试')
    } finally {
      savingRef.current = Math.max(0, savingRef.current - 1)
    }
  }

  // 复制必须“立刻”生效：异步 writeText 还没写完就按 Ctrl+V 会粘出上一次的旧内容，
  // 这里用同步的 execCommand 写剪贴板，写完再把焦点还回原来的单元格
  function writeClipboardSync(text: string) {
    const prev = document.activeElement as HTMLElement | null
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      document.body.appendChild(ta)
      ta.focus()
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      if (!ok) navigator.clipboard?.writeText(text).catch(() => {})
    } catch {
      navigator.clipboard?.writeText(text).catch(() => {})
    } finally {
      if (prev && document.body.contains(prev)) prev.focus()
    }
  }

  function copySelection() {
    if (rangeSel) {
      const r1 = Math.min(rangeSel.rowA, rangeSel.rowB)
      const r2 = Math.max(rangeSel.rowA, rangeSel.rowB)
      const c1 = Math.min(rangeSel.colA, rangeSel.colB)
      const c2 = Math.max(rangeSel.colA, rangeSel.colB)
      const lines: string[][] = []
      const styles: Array<Array<Record<string, any>>> = []
      for (let ri = r1; ri <= r2; ri++) {
        const row = allRows[ri]
        const cells: string[] = []
        const stRow: Array<Record<string, any>> = []
        for (let ci = c1; ci <= c2; ci++) {
          const col = cols[ci]
          cells.push(String(row?.data?.[col.key] ?? '').replace(/[\r\n]+/g, ' '))
          const st = (row?.data?.__styles || {})[col.key] || {}
          stRow.push(st)
        }
        lines.push(cells)
        styles.push(stRow)
      }
      const text = lines.map(l => l.join('\t')).join('\n')
      copiedRef.current = { rows: lines, styles, startRow: r1, startCol: c1 }
      writeClipboardSync(text)
      return
    }
    if (selectedRow == null) return
    const row = rowsRef.current.find(r => r.id === selectedRow) || allRows.find(r => r.id === selectedRow)
    if (!row) return
    if (selectedCol) {
      const val = String(row.data[selectedCol] ?? '').replace(/[\r\n]+/g, ' ')
      const st = (row.data.__styles || {})[selectedCol] || {}
      copiedRef.current = { rows: [[val]], styles: [[st]], startRow: 0, startCol: 0 }
      writeClipboardSync(val)
    } else {
      const cells = cols.map(c => String(row.data[c.key] ?? '').replace(/[\r\n]+/g, ' '))
      const stRow = cols.map(c => (row.data.__styles || {})[c.key] || {})
      const line = cells.join('\t').replace(/[\r\n]+$/, '')
      copiedRef.current = { rows: [cells], styles: [stRow], startRow: 0, startCol: 0 }
      writeClipboardSync(line)
    }
  }

  // 粘贴互斥锁：同一次 Ctrl+V 可能被容器 onPaste 与全局 paste 监听各触发一次，
  // 多行粘贴耗时较长时两次都会跑完，于是就“44 行又自动粘贴到下一行”多出一整段。
  // 只要上一次粘贴还没跑完，后面的触发一律忽略。
  async function pasteAtSelection(externalText?: string) {
    if (readOnly || pasteBusyRef.current) return
    pasteBusyRef.current = true
    try { await doPaste(externalText) } finally { pasteBusyRef.current = false }
  }

  async function doPaste(externalText?: string) {
    if (readOnly) return
    // 选区一律以 ref 为准：按钮/快捷键触发的粘贴不会用到上一帧的旧选区，不会写到别的行
    const curRowId = selectedRowRef.current
    const curColKey = selectedColRef.current
    let matrix: string[][] | null = null
    let styleMatrix: Array<Array<Record<string, any>>> | null = null
    if (externalText) {
      matrix = parseClipboardText(externalText)
      styleMatrix = matrix.map(row => row.map(() => ({})))
    } else {
      // 只认系统剪贴板，绝不回退到表内旧复制内容
      let clipText = ''
      try { clipText = await navigator.clipboard.readText() } catch {}
      if (!clipText || !clipText.trim()) {
        alert('读取不到剪贴板内容，请按 Ctrl+V 或使用右键“粘贴”')
        return
      }
      matrix = parseClipboardText(clipText)
      styleMatrix = matrix.map(row => row.map(() => ({})))
      const internal = copiedRef.current
      const internalText = internal?.rows?.length ? internal.rows.map(row => row.join('\t')).join('\n') : ''
      if (internalText && clipText.trim() === internalText.trim() && internal?.styles) {
        styleMatrix = internal.styles
      }
    }
    if (!matrix || !matrix.length) return
    writeSeqRef.current += 1

    // 粘贴永远从“当前选中的单元格”开始，不再参考可能过期的多选区域
    const selRowIdx = curRowId != null ? allRows.findIndex(r => r.id === curRowId) : -1
    const selColIdx = curColKey ? cols.findIndex(c => c.key === curColKey) : -1
    let rowStart = 0
    let colStart = 0
    if (selRowIdx >= 0 && selColIdx >= 0) {
      rowStart = selRowIdx
      colStart = selColIdx
    } else if (selRowIdx >= 0) {
      // 只选了整行（点了行号）时从该行第一列开始粘贴，不能落到表头第一行去
      rowStart = selRowIdx
      colStart = 0
    } else if (rangeSel) {
      rowStart = Math.min(rangeSel.rowA, rangeSel.rowB)
      colStart = Math.min(rangeSel.colA, rangeSel.colB)
    }

    // 这次粘贴会新建行（落在空白行或表格末尾）：1.5 秒内内容相同的重复触发只执行一次，
    // 否则同一份内容会被提交两遍，服务端就真的多出一行，看起来像“粘贴出两行”
    const createsRows = matrix.some((_, i) => {
      const target = allRows[rowStart + i]
      return !target || target._blank
    })
    if (createsRows) {
      const sig = matrix.map(row => row.join('\t')).join('\n')
      const last = lastPasteRef.current
      if (last.sig === sig && Date.now() - last.at < 4000) return
      lastPasteRef.current = { sig, at: Date.now() }
    }

    const prev = rowsRef.current
    const undoItem = pushUndoSnapshot(prev)

    const existingRows = [...prev]
    const rowPositions = new Map(prev.map((row, index) => [row.id, index]))
    let nextRowIndex = prev.reduce((max, row) => Math.max(max, row.rowIndex), 0) + 1
    let tempId = -Date.now()
    const pasteRowIndexes: number[] = []
    const payload: Array<{ id: number | null; data: Record<string, any>; tempId?: number; rowIndex?: number }> = []
    for (let i = 0; i < matrix.length; i++) {
      const targetRow = allRows[rowStart + i]
      const data: Record<string, any> = { ...(targetRow?.data || {}) }
      const styles: Record<string, any> = { ...(targetRow?.data?.__styles || {}) }
      for (let j = 0; j < matrix[i].length; j++) {
        const col = cols[colStart + j]
        if (!col) continue
        data[col.key] = /日期|时间|出生|生日|下款|结束|收款|还款|期限|年份/.test(col.label)
          ? normalizeDateInput(matrix[i][j])
          : matrix[i][j]
        if (styleMatrix?.[i]?.[j]) styles[col.key] = styleMatrix[i][j]
      }
      data.__styles = styles
      if (targetRow && !targetRow._blank) {
        const index = rowPositions.get(targetRow.id)
        if (index !== undefined) existingRows[index] = { ...existingRows[index], data }
        payload.push({ id: targetRow.id, data })
      } else {
        // 新建的行必须把“本地这笔行号”一起发给服务端：
        // 否则服务端按自己的最大行号另分配一个，两边行号对不上，
        // 实时同步就认不出“这条真实行就是刚才那笔临时行”，于是本机先显示临时行、
        // 5 秒后被同步又插进一条真实行 —— 看起来就是“粘贴出一模一样的两行”。
        const localRowIndex = nextRowIndex++
        existingRows.push({ id: tempId, rowIndex: localRowIndex, data, version: 0 })
        payload.push({ id: null, data, tempId, rowIndex: localRowIndex })
        pasteRowIndexes.push(localRowIndex)
        tempId--
      }
    }

    updateRows(existingRows)
    // 登记“这些行号是本次粘贴正在新建的”：实时推送先到时也按本机这笔临时行认领
    pasteRowIndexes.forEach(idx => pasteCreatingRef.current.add(idx))
    const affected = new Set<number>()
    for (const p of payload) if (p.id) affected.add(p.id)
    // 粘贴后不再把这些行“临时保留显示”：以前这么做过，结果查找 B 时会把之前查找 A 时粘贴的行
    // 闪出来。现在粘贴的内容就地写入，显示与否完全由当前查找/筛选条件决定，不会再冒出别的行。
    affected.forEach(id => recentPasteRef.current.set(id, Date.now()))
    // 刚粘贴的行同样记成本机刚改过：避免实时同步把保存前的旧快照回传过来，
    // 让刚粘上的内容先闪一下旧内容再变回来
    affected.forEach(id => localEditAtRef.current.set(id, Date.now()))
    affected.forEach(id => recentPasteRef.current.set(id, Date.now()))
    // 粘贴的每一格都上“格子锁”：行级保护只到 20 秒，过了之后旧快照回传仍可能把内容盖掉
    payload.forEach(p => {
      if (!p.id) return
      cols.forEach(c => {
        if (Object.prototype.hasOwnProperty.call(p.data, c.key)) markLocalCell(p.id, c.key, p.data[c.key])
      })
    })

    // 本次粘贴新建出来的真实行 id：收尾时用来清理“行号被服务端改掉、没配上的临时行”
    const createdRealIds = new Set<number>()
    const queue = chunk(payload, 100).map(batch => async () => {
      const res = await fetch('/api/rows/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId, rows: batch, reason: 'paste' }),
      })
      if (!res.ok) {
        const error: any = await res.json().catch(() => ({}))
        throw new Error(error?.error || `粘贴保存失败（${res.status}）`)
      }
      const result: any = await res.json().catch(() => ({}))
      const savedRows: Row[] = Array.isArray(result.rows) ? result.rows : []
      const replacements = new Map<number, Row>()
      const usedRealIds = new Set<number>()
      batch.forEach((item, index) => {
        if (item.tempId === undefined) return
        // 优先按顺序取；拿不到就按行号找（服务端返回顺序异常时也不会把临时行留在界面上）
        const saved = savedRows[index] || savedRows.find(r => r && r.rowIndex === item.rowIndex && !usedRealIds.has(r.id))
        if (!saved) return
        usedRealIds.add(saved.id)
        createdRealIds.add(saved.id)
        // 回包到达前用户已经在临时行里补填了格子：把临时行此刻的数据并进真实行，
        // 否则这几格只在本机临时行里，临时行一被替换就丢了（看起来像“输入的内容回弹”）
        const diffKeys = cols.filter(c =>
          String(rowsRef.current.find(r => r.id === item.tempId)?.data?.[c.key] ?? '') !==
          String((saved.data as any)?.[c.key] ?? ''))
        const tempNow = rowsRef.current.find(r => r.id === item.tempId)?.data
        const mergedSaved: Row = tempNow && diffKeys.length
          ? { ...saved, data: { ...saved.data, ...tempNow } }
          : saved
        if (tempNow && diffKeys.length) {
          const patchData = { ...mergedSaved.data }
          void fetch(`/api/rows/${saved.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: patchData }),
          }).catch(() => {})
        }
        replacements.set(item.tempId, mergedSaved)
        // 粘贴时新建的临时行换成真实行：格子锁跟着迁过去
        migrateLocalCells(item.tempId, saved.id)
      })
      if (replacements.size) {
        replacements.forEach(row => { affected.add(row.id); recentPasteRef.current.set(row.id, Date.now()) })
        // 替换时同时去掉可能已被实时同步插进来的同一条真实行，避免同一行显示两遍
        const seen = new Set<number>()
        const nextList: Row[] = []
        rowsRef.current.forEach(row => {
          const replaced = replacements.get(row.id)
          const target = replaced || row
          if (seen.has(target.id)) return
          seen.add(target.id)
          nextList.push(target)
        })
        // 临时行已经被实时推送先换掉了：按 id 把服务端这一行补进去，避免这一行凭空消失
        replacements.forEach(saved => {
          if (seen.has(saved.id)) return
          if (rowsRef.current.some(r => r.id === saved.id)) return
          seen.add(saved.id)
          nextList.push(saved)
        })
        updateRows(nextList)
      }
    })

    savingRef.current += 1
    void Promise.all(Array.from({ length: 2 }).map(async () => {
      while (queue.length) {
        const job = queue.shift()
        if (job) await job()
      }
    })).then(() => {
      pasteRowIndexes.forEach(idx => pasteCreatingRef.current.delete(idx))
      // 先把粘贴期间挂起的远端改动补上（这时候临时行已经换成真实行，不会再多插一条）
      flushPendingRemote()
      // 收尾：粘贴新建的临时行如果服务端已经有同内容真实行（回包映射漏了/被实时推送先替换），
      // 把残留的临时行清掉，否则界面上会多出重复的一行
      const list = rowsRef.current
      const realIndexes = new Set(list.filter(r => r.id > 0 && !r._blank).map(r => r.rowIndex))
      const realRows = list.filter(r => r.id > 0 && !r._blank && !r.data?.__deleted)
      const usedReal = new Set<number>()
      const cleaned = list.filter(r => {
        if (!(r.id < 0 && !r._blank && !r.data?.__deleted)) return true
        if (realIndexes.has(r.rowIndex)) return false
        // 服务端把行号改掉时上面按行号配不上，这里再按“内容一致”一对一配一次，
        // 免得这条临时行一直挂在界面上（过一阵才被整表刷新清掉，看着像闪一下又多一行）
        const matched = realRows.find(real => !usedReal.has(real.id) && sameRowContent(r, real))
        if (!matched) return true
        usedReal.add(matched.id)
        return false
      })
      if (cleaned.length !== list.length) updateRows(cleaned)
      return logSheetHistory('paste', prev, rowsRef.current, affected, undoItem)
    }).catch((e: any) => {
      updateRows(prev)
      pasteRowIndexes.forEach(idx => pasteCreatingRef.current.delete(idx))
      alert(e?.message || '粘贴保存失败，请重试')
    }).finally(() => {
      savingRef.current = Math.max(0, savingRef.current - 1)
    })
  }

  // 键盘上下左右移动选中单元格（与 WPS 一致）
  function moveSelectionCell(key: string) {
    const rowId = selectedRowRef.current
    const colKey = selectedColRef.current
    if (rowId == null || !colKey) return
    const rowIdx = allRows.findIndex(r => r.id === rowId)
    const colIdx = cols.findIndex(c => c.key === colKey)
    if (rowIdx < 0 || colIdx < 0) return
    let targetRow = rowIdx
    let targetCol = colIdx
    if (key === 'ArrowDown') targetRow = Math.min(allRows.length - 1, rowIdx + 1)
    if (key === 'ArrowUp') targetRow = Math.max(0, rowIdx - 1)
    if (key === 'ArrowRight') targetCol = Math.min(cols.length - 1, colIdx + 1)
    if (key === 'ArrowLeft') targetCol = Math.max(0, colIdx - 1)
    const nextRow = allRows[targetRow]
    const nextCol = cols[targetCol]
    if (!nextRow || !nextCol) return
    applySelection(nextRow.id, nextCol.key)
    setRangeSel({ rowA: targetRow, rowB: targetRow, colA: targetCol, colB: targetCol })
    if (targetRow * ROW_H < scrollTop) boxRef.current?.scrollTo({ top: targetRow * ROW_H })
    else if ((targetRow + 1) * ROW_H > scrollTop + viewH) boxRef.current?.scrollTo({ top: (targetRow + 1) * ROW_H - viewH })
  }

  function moveSelectedRow(delta: number) {
    if (!allRows.length) return
    const curIdx = selectedRow != null ? allRows.findIndex(r => r.id === selectedRow) : -1
    let targetIdx = curIdx
    if (delta > 0) {
      targetIdx = curIdx + 1
      while (targetIdx < allRows.length && allRows[targetIdx].data && Object.values(allRows[targetIdx].data).some(v => String(v ?? '').trim() !== '')) {
        targetIdx++
      }
      if (targetIdx >= allRows.length) targetIdx = allRows.length - 1
    } else {
      targetIdx = curIdx - 1
      while (targetIdx >= 0 && allRows[targetIdx].data && Object.values(allRows[targetIdx].data).some(v => String(v ?? '').trim() !== '')) {
        targetIdx--
      }
      if (targetIdx < 0) targetIdx = 0
    }
    const nextRow = allRows[targetIdx]
    if (!nextRow) return
    applySelection(nextRow.id, selectedColRef.current)
    setRangeSel(null)
    if (targetIdx * ROW_H < scrollTop) boxRef.current?.scrollTo({ top: targetIdx * ROW_H })
    else if ((targetIdx + 1) * ROW_H > scrollTop + viewH) boxRef.current?.scrollTo({ top: (targetIdx + 1) * ROW_H - viewH })
    if (selectedCol) {
      requestAnimationFrame(() => {
        const el = rootRef.current?.querySelector(`[data-row-id="${nextRow.id}"][data-col-key="${selectedCol}"]`) as HTMLElement | null
        el?.focus()
      })
    }
  }

  // 输入代理：只有“用户真的按了键”才算输入；其他软件热键直接注入的文字一律丢弃，
  // 避免莫名其妙往其它单元格里填内容
  function seedFromCapture(el: HTMLInputElement, rowId: number, colKey: string) {
    const text = el.value
    if (!text) return
    // 拼音/五笔等输入法正在组合时绝不能进入编辑态：一进入就会 setEditingCell、改写输入框样式和值，
    // 输入法组合被打断，第一个字母被“吃掉”（表现为 ni'h 这种断开的拼音）。
    // 组合结束后 onCompositionEnd 会再调用一次这里，那时才真正进入编辑。
    if (composingRef.current) return
    // 注意：这里绝对不能因为“按键时间较早”就把输入框清空。
    // 之前用 800ms 判断外部工具注入文字，结果正常快速输入（点击后立刻打字）也会被清掉，
    // 表现就是“刚打的字闪一下就没了”，已去掉这个判断。
    // 以“当前真正选中的单元格”为准：刚点了别的格子就立刻输入时，也不会把字写到上一格
    const targetRowId = selectedRowRef.current != null ? selectedRowRef.current : rowId
    const targetColKey = selectedColRef.current || colKey
    const row = allRows.find(item => item.id === targetRowId)
    if (!row || !targetColKey || readOnly) { el.value = ''; return }
    // 已经在编辑这一格（组合结束的兜底会和 change 重复触发）：不要重复进入，也不清空已输入的文字
    const cur = editingCellRef.current
    if (cur && cur.rowId === row.id && cur.colKey === targetColKey) return
    // 不清空输入框：输入的字留在同一个输入框里继续编辑，界面不会重建、不会闪
    startCellEdit(row, targetColKey, text)
  }

  // 编辑中：内容变化即时同步给别人（拼音组合中的半截拼音不推）
  function handleEditorChange(e: React.ChangeEvent<HTMLInputElement>, row: Row, colKey: string) {
    if ((e.nativeEvent as any).isComposing || composingRef.current) return
    editValueRef.current = e.currentTarget.value
    lastSentDraftRef.current = e.currentTarget.value
    pushDraft(draftRowId(row), colKey, e.currentTarget.value)
  }

  function handleEditorKeyDown(e: React.KeyboardEvent<HTMLInputElement>, row: Row, colKey: string) {
    // 组合中的回车是选候选词，不能当成保存
    if (e.nativeEvent.isComposing || composingRef.current) return
    if (e.key === 'Enter') { e.preventDefault(); commitCellEdit(); focusCellSurface() }
    if (e.key === 'Escape') {
      e.preventDefault()
      clearDraft(row.id, colKey)
      editingCellRef.current = null
      setEditingCell(null)
      dropTempRow(row.id)
      focusCellSurface()
    }
  }

  function handleCellPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    // 直接读本次粘贴事件里的最新剪贴板，并阻止冒泡到全局监听，避免重复粘贴
    e.stopPropagation()
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain')
    if (text) void pasteAtSelection(text)
    else void pasteAtSelection()
  }

  function handleCaptureKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    captureKeyAtRef.current = Date.now()
    const native: any = e.nativeEvent
    // 拼音组合过程中的按键一律交还输入法，绝不拦截，否则首个字母就会丢
    if (native.isComposing || composingRef.current || e.key === 'Process' || native.keyCode === 229) return
    const ctrl = e.ctrlKey || e.metaKey
    const row = currentSelectedRow()
    const colKey = selectedColRef.current
    if (e.key === 'Enter') {
      // 和 WPS 一致：选中状态按回车是往下走一格，要改内容用 F2 或再次点击
      e.preventDefault()
      moveSelectionCell('ArrowDown')
      return
    }
    if (e.key === 'F2') {
      if (!row || !colKey) return
      e.preventDefault()
      startCellEdit(row, colKey)
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.value = ''; return }
    if (e.key === 'Tab') { e.preventDefault(); moveSelectionCell(e.shiftKey ? 'ArrowLeft' : 'ArrowRight'); return }
    if (ctrl && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelection(); return }
    // Ctrl+V 交给浏览器原生 paste 事件，直接读 clipboardData，永远拿最新的系统剪贴板
    if (ctrl && e.key.toLowerCase() === 'v') return
    if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); if (!readOnly) undo(); return }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!readOnly) redo(); return }
    // 不拦截其它组合键（Ctrl+S、Ctrl+D 等），让浏览器/其它软件的快捷键照常工作
    if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      moveSelectedRow(e.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (!ctrl && !e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const multi = rangeSel && (rangeSel.rowA !== rangeSel.rowB || rangeSel.colA !== rangeSel.colB)
      if (!multi) { e.preventDefault(); moveSelectionCell(e.key) }
      return
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      if (readOnly) return
      if (rangeSel) { void clearSelectionCells(); return }
      if (row && colKey) void saveCell(row, colKey, '')
      else if (row) void clearRow(row)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (editingCell) return
    if (isEditableTarget()) return
    const tag = (e.target as HTMLElement)?.tagName
    const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'

    if (e.shiftKey && e.key === 'ArrowDown') { e.preventDefault(); moveSelectedRow(1); return }
    if (e.shiftKey && e.key === 'ArrowUp') { e.preventDefault(); moveSelectedRow(-1); return }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { copySelection(); e.preventDefault(); return }
    // Ctrl+V 交给浏览器原生 paste 事件，直接取 clipboardData，避免读到旧的表内复制内容
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { return }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); if (!readOnly) undo(); return }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!readOnly) redo(); return }

    // Enter / F2 进入编辑，单击选中后也能直接用键盘修改
    if ((e.key === 'Enter' || e.key === 'F2') && !isInput && selectedRow != null && cols.length) {
      const row = allRows.find(item => item.id === selectedRow)
      if (row && !readOnly) {
        e.preventDefault()
        startCellEdit(row, selectedCol || cols[0].key)
        return
      }
    }

    // 拼音输入法组合过程（key=Process / keyCode=229）交还给输入法处理，不能拦截，否则首个字母会丢
    if (e.nativeEvent.isComposing || e.key === 'Process' || (e.nativeEvent as any).keyCode === 229) return

    // 选中后直接输入字符即进入编辑（与 WPS 一致），同时保留复制能力
    if (!isInput && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && selectedRow != null && selectedCol && !readOnly) {
      const multi = rangeSel && (rangeSel.rowA !== rangeSel.rowB || rangeSel.colA !== rangeSel.colB)
      const row = allRows.find(item => item.id === selectedRow)
      if (row && !multi) {
        e.preventDefault()
        startCellEdit(row, selectedCol, e.key)
        return
      }
    }

    // 方向键在选中单元格之间移动
    if (!isInput && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const multi = rangeSel && (rangeSel.rowA !== rangeSel.rowB || rangeSel.colA !== rangeSel.colB)
      if (!multi && selectedRow != null && selectedCol) {
        e.preventDefault()
        moveSelectionCell(e.key)
        return
      }
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && !isInput) {
      if (readOnly) return
      e.preventDefault()
      if (rangeSel) { void clearSelectionCells(); return }
      if (selectedRow != null) {
        const r = rowsRef.current.find(x => x.id === selectedRow)
        if (r) {
          if (selectedCol) saveCell(r, selectedCol, '')
          else clearRow(r)
        }
      }
      return
    }
  }

  useEffect(() => {
    function onGlobalKeyDown(e: KeyboardEvent) {
      // Ctrl/Cmd + S：拦截浏览器“保存网页”，改为把剪贴板内容粘贴到当前选中的单元格
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        e.stopPropagation()
        if (editingCell) commitCellEdit()
        else if (!readOnly) void pasteAtSelection()
        return
      }
      if (editingCell) return
      if (isEditableTarget()) return
      const tag = (document.activeElement as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const root = rootRef.current
      if (!root || (e.target instanceof Node && root.contains(e.target))) return
      // 这里以前有一段“焦点不在表格里时，把按键直接补进当前选中单元格”的兜底。
      // 它会把整个单元格的内容覆盖成这一个字符（正在输入的 123 变成 4 / 变空），
      // 是“输入时闪一下、内容丢失”的直接原因之一，已删除。
      // 正常输入由每格自带的输入代理接收（选中格出现时自动聚焦），不需要这条兜底。
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') copySelection()
      // 焦点不在表格内时，方向键同样可以移动选中单元格
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        selectedRow != null && selectedCol) {
        e.preventDefault()
        moveSelectionCell(e.key)
      }
      if (e.shiftKey && e.key === 'ArrowDown') { e.preventDefault(); moveSelectedRow(1) }
      if (e.shiftKey && e.key === 'ArrowUp') { e.preventDefault(); moveSelectedRow(-1) }
    }
    document.addEventListener('keydown', onGlobalKeyDown)
    // 任何快捷键/外部工具触发的粘贴事件都写入当前选中单元格
    function onGlobalPaste(e: ClipboardEvent) {
      if (editingCellRef.current || isEditableTarget()) return
      const text = e.clipboardData?.getData('text/plain')
      if (!text) return
      e.preventDefault()
      void pasteAtSelection(text)
    }
    document.addEventListener('paste', onGlobalPaste)
    // 切到其它软件后再回来，表内旧复制内容一律作废，防止误粘旧数据
    function onWindowBlur() { copiedRef.current = null }
    window.addEventListener('blur', onWindowBlur)
    return () => {
      document.removeEventListener('keydown', onGlobalKeyDown)
      document.removeEventListener('paste', onGlobalPaste)
      window.removeEventListener('blur', onWindowBlur)
    }
  })

  const orangeBox = 'outline outline-2 outline-orange-500 -outline-offset-1 z-20'
  const redWhole = 'outline outline-4 outline-red-600 -outline-offset-2 z-30'
  const tableWidth = cols.reduce((s, c) => s + (c.width || 100), 48)
  const formulaRow = selectedRow != null ? allRows.find(row => row.id === selectedRow) : null
  const formulaCol = selectedCol ? cols.find(col => col.key === selectedCol) : null
  const formulaValue = formulaRow && formulaCol ? String(formulaRow.data[formulaCol.key] ?? '') : ''

  const reasonLabels: Record<string, string> = {
    'edit-cell': '编辑单元格',
    'add-rows': '新增行',
    'delete-rows': '删除行',
    'clear-row': '清除本行',
    'clear-cells': '清除选区',
    'clear-all': '清除全表',
    'apply-color': '修改颜色',
    'merge-cells': '合并单元格',
    'unmerge-cells': '取消合并',
    paste: '粘贴内容',
    undo: '撤销操作',
    redo: '恢复操作',
    restore: '历史恢复',
  }

  function historyName(change: any) {
    const nameCol = cols.find(col => /姓名|名字|客户名称|名称/.test(col.label) || /(^|_)name$/i.test(col.key))
    if (!nameCol) return ''
    return String(change?.nextData?.[nameCol.key] ?? change?.prevData?.[nameCol.key] ?? '').trim()
  }

  function historyDiffs(change: any) {
    const prev = change?.prevData
    const next = change?.nextData
    if (prev === null) return ['新增这一行']
    if (next === null) return ['删除这一行']
    if (!prev?.__deleted && next?.__deleted) return ['删除这一行']
    if (prev?.__deleted && !next?.__deleted) return ['恢复这一行']
    const keys = Array.from(new Set([...Object.keys(prev || {}), ...Object.keys(next || {})]))
      .filter(key => !key.startsWith('__'))
      .filter(key => JSON.stringify(prev?.[key]) !== JSON.stringify(next?.[key]))
    const diffs = keys.slice(0, 4).map(key => {
      const label = cols.find(col => col.key === key)?.label || key
      const format = (value: any) => {
        const text = String(value ?? '').trim() || '（空）'
        return text.length > 36 ? `${text.slice(0, 36)}…` : text
      }
      return `${label}：${format(prev?.[key])} → ${format(next?.[key])}`
    })
    if (keys.length > 4) diffs.push(`另有 ${keys.length - 4} 个字段变更`)
    if (!diffs.length && JSON.stringify(prev?.__styles) !== JSON.stringify(next?.__styles)) diffs.push('单元格颜色/样式已修改')
    if (!diffs.length && JSON.stringify(prev?.__merge) !== JSON.stringify(next?.__merge)) diffs.push('合并区域已修改')
    return diffs
  }

  function renderHistoryEntry(h: any) {
    const changes = Array.isArray(h.snapshot?.changes) ? h.snapshot.changes : []
    const names = Array.from(new Set(changes.map(historyName).filter(Boolean))).slice(0, 3)
    return (
      <li key={h.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap text-[13px]">
              <span className="font-medium text-slate-500">{new Date(h.changedAt).toLocaleTimeString('zh-CN', { hour12: false })}</span>
              <span className="font-semibold text-slate-800">{reasonLabels[h.reason] || h.reason || '修改'}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">操作人：{h.changedByName || `用户 ${h.changedBy || ''}`}</span>
              {changes.length > 0 && <span className="text-xs text-slate-400">{changes.length} 行</span>}
            </div>
            {names.length > 0 && <div className="mt-1 text-[13px] font-medium text-blue-700">姓名：{names.join('、')}</div>}
            {changes.slice(0, 3).map((change: any, index: number) => (
              <div key={`${change.id}-${index}`} className="mt-1 text-xs leading-5 text-slate-600">
                {historyDiffs(change).map((text, diffIndex) => <div key={diffIndex}>行 {change.id} · {text}</div>)}
              </div>
            ))}
            {changes.length > 3 && <div className="mt-1 text-xs text-slate-400">另有 {changes.length - 3} 行变更，可点击恢复找回</div>}
            {h.reason === 'clear-all' && <div className="mt-1 text-xs text-slate-600">清除了 {h.snapshot?.clearedRows?.length || 0} 行，可点击恢复找回</div>}
          </div>
          {!readOnly && <button onClick={() => restoreHistory(h.recordId, h.id, h.tableName)} className="shrink-0 rounded-md border border-blue-200 px-2.5 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50">恢复</button>}
        </div>
      </li>
    )
  }

  const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  const todayKey = dayKey(new Date())
  const todayHistory = history.filter(item => dayKey(new Date(item.changedAt)) === todayKey)
  const pastMonthMap = new Map<string, Map<string, any[]>>()
  history.filter(item => dayKey(new Date(item.changedAt)) !== todayKey).forEach(item => {
    const key = dayKey(new Date(item.changedAt))
    const month = key.slice(0, 7)
    if (!pastMonthMap.has(month)) pastMonthMap.set(month, new Map())
    const days = pastMonthMap.get(month)!
    if (!days.has(key)) days.set(key, [])
    days.get(key)!.push(item)
  })
  const pastMonths = Array.from(pastMonthMap.entries()).sort((a, b) => b[0].localeCompare(a[0]))

  return (
    <div ref={rootRef} className="space-y-2 outline-none" onKeyDown={handleKeyDown} tabIndex={-1}>
      {(userSlot || viewers.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-1.5 text-sm text-slate-700">
          {userSlot}
          {viewers.length > 0 && (
            <>
              <span className="font-semibold text-slate-600">正在查看：</span>
              {viewers.map(viewer => (
                <span key={viewer.userId} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${viewer.role === 'user' ? 'bg-green-500' : 'bg-blue-500'}`} />
                  <span className="font-medium">{viewer.role === 'super_admin' ? '管理员' : viewer.username}</span>
                  {viewer.role !== 'user' && viewer.role !== 'super_admin' && (
                    <span className="text-[11px] text-blue-600">（管理员）</span>
                  )}
                  {me?.id === viewer.userId && <span className="text-[11px] text-slate-400">我</span>}
                </span>
              ))}
              {viewers.some(viewer => viewer.role !== 'user' && me?.role === 'user') && (
                <span className="text-xs text-blue-600">管理员正在查看，筛选条件会自动同步</span>
              )}
            </>
          )}
        </div>
      )}
      {/* 统计条：独立组件，只读数据，不影响表格的输入与同步 */}
      <WorkbookStats rows={rows as any} cols={cols as any} />
      <div className={isPage ? '' : 'grid gap-3 lg:grid-cols-2'}>
      <div className="order-1 flex items-center gap-3 rounded-xl border border-slate-200 bg-gradient-to-r from-white to-slate-50 px-4 py-3 shadow-sm">
        <div className="w-36 shrink-0">
          <div className="text-[14px] font-semibold text-slate-700 truncate">{formulaCol?.label || '单元格内容'}</div>
          <div className="mt-0.5 text-xs text-slate-400">查看或编辑完整内容</div>
        </div>
        <textarea
          rows={2}
          value={formulaDraft ?? formulaValue}
          readOnly={readOnly || !formulaRow || !formulaCol}
          onFocus={() => {
            const rowId = selectedRowRef.current
            const colKey = selectedColRef.current
            formulaTargetRef.current = rowId != null && colKey ? { rowId, colKey } : null
          }}
          onChange={e => setFormulaDraft(e.target.value)}
          onBlur={commitFormulaEdit}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              commitFormulaEdit()
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              setFormulaDraft(null)
            }
          }}
          placeholder="选择单元格后，可在这里查看完整内容并直接修改"
          className="flex-1 min-w-0 resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-[14px] leading-6 font-normal text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 read-only:bg-slate-50 read-only:text-slate-500"
          spellCheck={false}
        />
      </div>
      {!isPage && (
        <div className="order-2 flex flex-col justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
          <div className="flex items-center gap-2 text-[13px]">
            <span className="font-semibold text-slate-700">密码生成器</span>
            <span className="text-slate-400">长度</span>
            <select
              value={pwLength}
              onChange={e => setPwLength(Number(e.target.value))}
              className="rounded-md border border-slate-300 px-1.5 py-1 text-[13px] outline-none focus:border-blue-500"
            >
              {Array.from({ length: 16 }).map((_, i) => (
                <option key={i} value={i + 5}>{i + 5}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={generatePassword}
              className="rounded-md bg-blue-600 px-2.5 py-1 text-[13px] font-medium text-white transition hover:bg-blue-700"
            >生成密码</button>
            <button
              type="button"
              onClick={() => { setPwList([]); setPwCopied('') }}
              className="rounded-md border border-slate-300 px-2.5 py-1 text-[13px] text-slate-600 transition hover:bg-slate-50"
            >清空密码表</button>
            {pwCopied && <span className="text-[12px] text-green-600">已复制</span>}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap pb-0.5">
            {pwList.length === 0 && <span className="text-[12px] text-slate-400">生成的密码会横着显示在这里，点一下就复制</span>}
            {pwList.map((pw, i) => (
              <button
                key={`${pw}-${i}`}
                type="button"
                onClick={() => copyPassword(pw)}
                title="点击复制"
                className="shrink-0 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 font-mono text-[13px] text-blue-800 transition hover:bg-blue-100"
              >{pw}</button>
            ))}
          </div>
        </div>
      )}
      </div>
      {tabsSlot}
      <div className="toolbar flex items-center gap-2 flex-wrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-[14px] shadow-sm">
        <input value={query} onFocus={() => { queryFocusRef.current = true }} onBlur={() => { queryFocusRef.current = false }} onChange={e => handleQueryChange(e.target.value)} placeholder="查找全部内容（自动清除筛选）" className="w-56 rounded-md border border-slate-300 px-3 py-1.5 text-[14px] outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
        <label className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[14px] ${selectedCol ? 'bg-blue-50 text-blue-700' : 'bg-slate-50 text-slate-400'}`} title="先点击表头或单元格选择一列，再单独设置该列是否显示年份">
          <input
            type="checkbox"
            disabled={!selectedCol}
            checked={selectedCol ? yearCols[selectedCol] === true : false}
            onChange={e => {
              if (!selectedCol) return
              const key = selectedCol
              setYearCols(prev => ({ ...prev, [key]: e.target.checked }))
            }}
          />
          {selectedCol ? `当前列显示年份` : '选择列后设置年份'}
        </label>
        <button onClick={clearAllFilters} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">清除筛选</button>
        {!readOnly && <button onClick={addRow} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">+ 新增行</button>}
        {!readOnly && <button onClick={addColumn} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">+ 插入列</button>}
        {!readOnly && selectedCol && <button onClick={deleteColumn} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">删除选中列</button>}
        {!readOnly && (
          <>
            <button onClick={mergeCells} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">合并单元格</button>
            <button onClick={unmergeCells} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">取消合并</button>
            <button disabled={selectedRow == null && selectedRows.size === 0} onClick={() => { const r = rowsRef.current.find(x => x.id === selectedRow); if (r) clearRow(r) }} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50 disabled:opacity-40">清除本行</button>
            <button disabled={selectedRow == null && selectedRows.size === 0 && !rangeSel} onClick={deleteSelectedRows} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50 disabled:opacity-40">删除选中行</button>
          </>
        )}
        <button data-history-btn onClick={() => openHistory()} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">历史</button>
        {!readOnly && (
          <>
            <button onClick={undo} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50" title="撤销">⟲</button>
            <button onClick={redo} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50" title="恢复">⟳</button>
            <ColorPicker label="字体色" onPick={c => applyColor('font', c)} />
            <ColorPicker label="填充色" onPick={c => applyColor('bg', c)} />
            {allSelected && <button onClick={clearAllRows} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-700 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">清除全表内容</button>}
          </>
        )}
        {readOnly && <span className="rounded bg-amber-50 px-2 py-1 text-amber-700">只读</span>}
        <span className="text-gray-500">共 {realRowCount} 行{displayed.length !== realRowCount ? `（筛选后 ${displayed.length} 行）` : ''}</span>
        {loading && <span className="text-blue-600">加载中…</span>}
      </div>

      {summary && (
        <div className="bg-blue-50 border border-black text-sm px-3 py-1.5 rounded">
          <strong>{summary.label}</strong>：计数 {summary.count}
          {summary.sum !== null && `，求和 ${fmtNum(summary.sum)}，平均值 ${fmtNum(summary.avg)}`}
          <button onClick={() => setSummary(null)} className="ml-3 text-xs text-blue-600">关闭</button>
        </div>
      )}

      {historyOpen && (
        <div className="history-panel rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-lg">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <div className="text-[15px] font-bold text-slate-800">历史记录</div>
              <div className="mt-0.5 text-xs text-slate-500">近 6 个月，最多 500 条；今天直接展开，此前按月、日收纳</div>
            </div>
            <button onClick={() => setHistoryOpen(false)} className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs text-slate-600 hover:bg-slate-100">关闭</button>
          </div>
          <div className="max-h-[28rem] space-y-3 overflow-auto pr-1 text-sm">
            {!history.length && <div className="rounded-lg border border-dashed border-slate-300 bg-white py-8 text-center text-slate-400">暂无历史记录</div>}
            {todayHistory.length > 0 && (
              <section>
                <div className="mb-2 flex items-center gap-2 text-[13px] font-bold text-slate-700"><span className="h-2 w-2 rounded-full bg-green-500" />今天</div>
                <ul className="space-y-2">{todayHistory.map(renderHistoryEntry)}</ul>
              </section>
            )}
            {pastMonths.map(([month, days]) => {
              const monthKey = `history-month-${month}`
              const monthOpen = expanded.has(monthKey)
              const monthCount = Array.from(days.values()).reduce((sum, list) => sum + list.length, 0)
              const [year, monthNumber] = month.split('-').map(Number)
              return (
                <section key={month} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <button onClick={() => toggleExpand(monthKey)} className="flex w-full items-center justify-between bg-slate-100 px-3 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-200">
                    <span>{monthOpen ? '▾' : '▸'} {year}年{monthNumber}月</span><span className="text-xs font-normal text-slate-500">{monthCount} 条</span>
                  </button>
                  {monthOpen && (
                    <div className="space-y-2 p-2">
                      {Array.from(days.entries()).sort((a, b) => b[0].localeCompare(a[0])).map(([day, list]) => {
                        const dayOpenKey = `history-day-${day}`
                        const dayOpen = expanded.has(dayOpenKey)
                        return (
                          <div key={day} className="rounded-lg border border-slate-100">
                            <button onClick={() => toggleExpand(dayOpenKey)} className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs font-medium text-slate-600 hover:bg-slate-50">
                              <span>{dayOpen ? '▾' : '▸'} {Number(day.slice(5, 7))}月{Number(day.slice(8, 10))}日</span><span className="text-slate-400">{list.length} 条</span>
                            </button>
                            {dayOpen && <ul className="space-y-2 p-2">{list.map(renderHistoryEntry)}</ul>}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        </div>
      )}

      <div
        ref={boxRef}
        className={`overflow-auto border-2 border-black bg-white relative select-none ${allSelected ? redWhole : ''}`}
        style={{ height: '70vh', overflowAnchor: 'none' }}
        onMouseUp={() => {
          draggingRef.current = false
          draggingStartRef.current = null
          document.body.style.userSelect = ''
        }}
        onPaste={e => {
          if (isEditableTarget()) return
          // 阻止冒泡到 document 的全局粘贴监听，避免同一次粘贴被执行两遍
          e.stopPropagation()
          e.preventDefault()
          const text = e.clipboardData.getData('text/plain')
          if (text) void pasteAtSelection(text)
        }}
        // 还没进入编辑就在选中的单元格上打字：此时输入法把组合过程挂在表格容器上。
        // 组合期间只缓存内容、绝不抢焦点（抢焦点会中断组合，首个字母就丢了），
        // 组合结束后再打开编辑框并带上完整文字。
        onCompositionStart={e => {
          if ((e.target as HTMLElement)?.tagName === 'INPUT') return
          composingRef.current = true; composingAtRef.current = Date.now()
          composingBufRef.current = ''
        }}
        onCompositionUpdate={e => {
          if ((e.target as HTMLElement)?.tagName === 'INPUT') return
          if (typeof e.data === 'string' && e.data) composingBufRef.current = e.data
        }}
        onCompositionEnd={e => {
          if ((e.target as HTMLElement)?.tagName === 'INPUT') return
          composingRef.current = false
          const text = (typeof e.data === 'string' && e.data) ? e.data : composingBufRef.current
          composingBufRef.current = ''
          const row = allRows.find(r => r.id === selectedRowRef.current)
          if (!text || !row || !selectedColRef.current || readOnly) return
          startCellEdit(row, selectedColRef.current, text)
        }}
        onScroll={e => {
          if (restoringScrollRef.current) return
          setScrollTop((e.target as HTMLDivElement).scrollTop)
        }}
      >
        <div style={{ height: totalH + 40, position: 'relative' }}>
          <div className="sticky top-0 z-40 bg-white" style={{ borderBottom: '1px solid #000' }}>
            <table className="min-w-full text-sm border-collapse" style={{ tableLayout: 'fixed', width: tableWidth, borderCollapse: 'collapse' }}>
              <colgroup>
                <col style={{ width: 48 }} />
                {cols.map(c => <col key={c.key} style={{ width: c.width || 100 }} />)}
              </colgroup>
              <thead>
                <tr>
                  <th
                    style={{ backgroundColor: '#2563eb', color: '#fff', border: '1px solid #000' }}
                    className={`p-2 text-left cursor-pointer ${allSelected ? redWhole : ''}`}
                    onClick={(e) => { e.stopPropagation(); setAllSelected(v => !v); applySelection(null, null); setSelectedRows(new Set()); setRangeSel(null) }}
                  >#</th>
                  {cols.map((c) => {
                    const isColSel = selectedCol === c.key && selectedRow == null
                    return (
                      <th
                        key={c.key}
                        style={{ backgroundColor: '#2563eb', color: '#fff', border: '1px solid #000' }}
                        className={`p-2 text-left relative align-top ${isColSel ? orangeBox : ''}`}
                        onClick={() => { applySelection(null, c.key); setSelectedRows(new Set()); setAllSelected(false); calcSummary(c) }}
                      >
                        <div className="flex items-start justify-between gap-1">
                          {editingCol === c.key ? (
                            <textarea
                              autoFocus
                              rows={2}
                              value={c.label}
                              onChange={e => {
                                const next = cols.map(x => x.key === c.key ? { ...x, label: e.target.value } : x)
                                setCols(next)
                              }}
                              onBlur={async () => {
                                setEditingCol(null)
                                saveColsCache(sheetId, cols)
                                const res = await fetch(colsApi, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ columns: cols }),
                                })
                                if (!res.ok) alert('保存表头失败')
                              }}
                              className="bg-white text-black border border-black rounded px-1 text-sm w-24 resize-none"
                            />
                          ) : (
                            <span onDoubleClick={e => { e.stopPropagation(); setEditingCol(c.key) }} className="whitespace-normal break-words leading-tight">{c.label}</span>
                          )}
                          <button
                            onClick={e => { e.stopPropagation(); setOpenCol(openCol === c.key ? null : c.key); setTab('values'); setSearchFilter(filterQuery[c.key] || '') }}
                            title={colFiltered(c) ? '已设置筛选，点击修改' : '筛选'}
                            className={`relative text-xs border border-black rounded px-1 shrink-0 ${colFiltered(c) ? 'bg-amber-400 text-black font-bold' : 'bg-white text-black'}`}
                          >
                            ▼
                            {colFiltered(c) && (
                              <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-600 ring-1 ring-white" />
                            )}
                          </button>
                        </div>
                        <div onMouseDown={e => startResize(c.key, e)} className="absolute right-0 top-0 h-full w-1 cursor-col-resize" />
                        {openCol === c.key && (
                          <div className="sheet-filter-panel absolute left-0 top-full z-50 bg-white text-black border border-black rounded shadow p-2 w-72 max-h-96 overflow-auto">
                            <div className="flex gap-2 text-xs border-b border-black pb-1 mb-2">
                              <button onClick={() => { setSortCol(c.key); setSortDir('asc') }} className="text-blue-600">升序</button>
                              <button onClick={() => { setSortCol(c.key); setSortDir('desc') }} className="text-blue-600">降序</button>
                              <button onClick={() => { setSortCol(null); setSortDir('asc') }} className="text-blue-600">颜色排序</button>
                            </div>
                            <div className="flex gap-2 text-xs border-b border-black pb-1 mb-2">
                              <button onClick={() => setTab('values')} className={tab === 'values' ? 'text-blue-600' : ''}>按内容</button>
                              <button onClick={() => setTab('color')} className={tab === 'color' ? 'text-blue-600' : ''}>按颜色</button>
                              <button onClick={() => setTab('cond')} className={tab === 'cond' ? 'text-blue-600' : ''}>按条件</button>
                            </div>
                            {isDateCol(c) && (
                              <label className="mb-2 flex items-center gap-2 rounded-md bg-blue-50 px-2 py-1.5 text-xs font-medium text-blue-700">
                                <input
                                  type="checkbox"
                                  checked={yearCols[c.key] === true}
                                  onChange={e => setYearCols(prev => ({ ...prev, [c.key]: e.target.checked }))}
                                />
                                此列显示年份（仅影响本列）
                              </label>
                            )}
                            {tab === 'values' && (
                              <div>
                                <input
                                  value={filterQuery[c.key] || ''}
                                  onChange={e => {
                                    const value = e.target.value
                                    setSearchFilter(value)
                                    // 输入名字筛选后视图直接滚到最后一行结果
                                    scrollViewToLast()
                                    // 只改这一列的筛选，其它列的条件保持不动（清除全部请用顶部“清除筛选”）
                                    setFilters(f => { const n = { ...f }; delete n[c.key]; return n })
                                    setFilterQuery(q => {
                                      const n = { ...q }
                                      if (value.trim()) n[c.key] = value
                                      else delete n[c.key]
                                      return n
                                    })
                                  }}
                                  placeholder="输入名称或内容直接筛选"
                                  className="border border-black rounded text-xs w-full mb-1 px-1 py-1"
                                />
                                {filterQuery[c.key] && (
                                  <button
                                    onClick={() => {
                                      setFilterQuery(q => { const n = { ...q }; delete n[c.key]; return n })
                                      setFilters(f => { const n = { ...f }; delete n[c.key]; return n })
                                      setSearchFilter('')
                                    }}
                                    className="mb-2 text-xs text-red-600"
                                  >× 清除本列筛选</button>
                                )}
                                <div className="flex gap-2 text-xs mb-1">
                                  <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set(allFilterValues) }))}>全选</button>
                                  <button onClick={() => setFilters(f => ({ ...f, [c.key]: new Set() }))}>反选</button>
                                  <button onClick={() => { setFilters(f => { const n = { ...f }; delete n[c.key]; return n }); setFilterQuery(q => { const n = { ...q }; delete n[c.key]; return n }) }}>清除</button>
                                </div>
                                {isDateCol(c) ? (
                                  <div className="max-h-48 overflow-auto">
                                    {dateYears.map(y => {
                                      const months = dateGroups[y]
                                      const yearVals = Object.entries(months).flatMap(([mo, days]) =>
                                        Object.keys(days).map(d => `${y}/${String(Number(mo)).padStart(2, '0')}/${String(Number(d)).padStart(2, '0')}`)
                                      )
                                      const yKey = `y-${y}`
                                      return (
                                        <div key={y}>
                                          <div className="flex items-center gap-1 text-xs">
                                            <button type="button" onClick={() => toggleExpand(yKey)} className="w-4">{expanded.has(yKey) ? '▾' : '▸'}</button>
                                            <input type="checkbox" onChange={e => setDateFilterSet(c.key, yearVals, e.target.checked)} />
                                            <span>{y}年 ({yearVals.length})</span>
                                          </div>
                                          {expanded.has(yKey) && Object.keys(months).map(Number).sort((a, b) => a - b).map(mo => {
                                            const days = months[mo]
                                            const monthVals = Object.keys(days).map(d => `${y}/${String(mo).padStart(2, '0')}/${String(Number(d)).padStart(2, '0')}`)
                                            const mKey = `m-${y}-${mo}`
                                            return (
                                              <div key={mo} className="ml-4">
                                                <div className="flex items-center gap-1 text-xs">
                                                  <button type="button" onClick={() => toggleExpand(mKey)} className="w-4">{expanded.has(mKey) ? '▾' : '▸'}</button>
                                                  <input type="checkbox" onChange={e => setDateFilterSet(c.key, monthVals, e.target.checked)} />
                                                  <span>{mo}月 ({monthVals.length})</span>
                                                </div>
                                                {expanded.has(mKey) && Object.keys(days).map(Number).sort((a, b) => a - b).map(d => {
                                                  const val = `${y}/${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')}`
                                                  return (
                                                    <label key={d} className="flex items-center gap-1 text-xs ml-4">
                                                      <input type="checkbox" checked={(filters[c.key] || new Set()).has(val)} onChange={e => setDateFilterSet(c.key, [val], e.target.checked)} />
                                                      {d}日 ({days[d]})
                                                    </label>
                                                  )
                                                })}
                                              </div>
                                            )
                                          })}
                                        </div>
                                      )
                                    })}
                                  </div>
                                ) : (
                                  <div className="max-h-48 overflow-auto">
                                    {filterValues.slice(0, 300).map(item => (
                                      <label key={item.value || '(空)'} className="flex items-center gap-1 text-xs py-0.5">
                                        <input type="checkbox" checked={(filters[c.key] || new Set()).has(item.value)} onChange={e => setFilters(f => {
                                          const set = new Set(f[c.key] || [])
                                          if (e.target.checked) set.add(item.value); else set.delete(item.value)
                                          return { ...f, [c.key]: set }
                                        })} />
                                        <span className="flex-1 truncate">{item.value || '(空)'}</span>
                                        <span className="text-gray-400">({item.count})</span>
                                      </label>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                            {tab === 'color' && (
                              <div className="text-xs text-gray-700 space-y-2">
                                <div>
                                  <div>按单元格背景颜色筛选：</div>
                                  <div className="flex gap-2 mt-1 flex-wrap items-center">
                                    <button
                                      title="无填充/白"
                                      onClick={() => { setColorCol(c.key); setColorBg(cf => { const s = new Set(cf); if (s.has('__none__')) s.delete('__none__'); else s.add('__none__'); return s }) }}
                                      className={`w-6 h-6 rounded-full border border-black bg-white flex items-center justify-center ${colorBg.has('__none__') ? 'ring-2 ring-blue-500' : ''}`}
                                    >
                                      <span className="block w-4 h-[1px] bg-black rotate-45" />
                                    </button>
                                    {columnColors.bg.map(col => (
                                      <button
                                        key={col}
                                        onClick={() => { setColorCol(c.key); setColorBg(cf => { const s = new Set(cf); if (s.has(col)) s.delete(col); else s.add(col); return s }) }}
                                        className={`w-6 h-6 rounded-full border border-black ${colorBg.has(col) ? 'ring-2 ring-blue-500' : ''}`}
                                        style={{ backgroundColor: col }}
                                        title={col}
                                      />
                                    ))}
                                  </div>
                                </div>
                                <div>
                                  <div>按文字颜色筛选：</div>
                                  <div className="flex gap-2 mt-1 flex-wrap items-center">
                                    <button
                                      title="无字体色"
                                      onClick={() => { setColorCol(c.key); setColorFont(cf => { const s = new Set(cf); if (s.has('__none__')) s.delete('__none__'); else s.add('__none__'); return s }) }}
                                      className={`w-6 h-6 rounded-full border border-black bg-white flex items-center justify-center font-bold ${colorFont.has('__none__') ? 'ring-2 ring-blue-500' : ''}`}
                                    >
                                      <span className="block w-4 h-[1px] bg-black rotate-45" />
                                    </button>
                                    {columnColors.font.map(col => (
                                      <button
                                        key={col}
                                        onClick={() => { setColorCol(c.key); setColorFont(cf => { const s = new Set(cf); if (s.has(col)) s.delete(col); else s.add(col); return s }) }}
                                        className={`w-6 h-6 rounded-full border border-black bg-white flex items-center justify-center font-bold ${colorFont.has(col) ? 'ring-2 ring-blue-500' : ''}`}
                                        style={{ color: col }}
                                        title={col}
                                      >A</button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}
                            {tab === 'cond' && (
                              <div className="space-y-1">
                                <div className="flex gap-2 text-xs">
                                  <select value={condMode} onChange={e => setCondMode(e.target.value as any)} className="border border-black rounded px-1 py-0.5">
                                    <option value="contains">包含</option>
                                    <option value="eq">等于</option>
                                    <option value="neq">不等于</option>
                                    <option value="gt">大于</option>
                                    <option value="lt">小于</option>
                                  </select>
                                  <input value={condText} onChange={e => setCondText(e.target.value)} className="border border-black rounded px-1 py-0.5 flex-1" placeholder="条件值" />
                                  <button
                                    onClick={() => {
                                      const v = condText.trim()
                                      const col = c.key
                                      if (!v) { setFilters(f => { const n = { ...f }; delete n[col]; return n }); return }
                                      const matched = rows.filter(r => {
                                        const raw = String(r.data[col] ?? '').trim()
                                        const n1 = Number(raw); const n2 = Number(v)
                                        if (condMode === 'contains') return raw.includes(v)
                                        if (condMode === 'eq') return raw === v
                                        if (condMode === 'neq') return raw !== v
                                        if (condMode === 'gt') return Number.isFinite(n1) && Number.isFinite(n2) && n1 > n2
                                        if (condMode === 'lt') return Number.isFinite(n1) && Number.isFinite(n2) && n1 < n2
                                        return true
                                      }).map(r => String(r.data[col] ?? '').trim())
                                      setFilters(f => ({ ...f, [col]: new Set(matched) }))
                                    }}
                                    className="border border-black rounded px-2"
                                  >应用</button>
                                </div>
                              </div>
                            )}
                            <div className="flex justify-end gap-2 mt-2 border-t border-black pt-2">
                              <button
                                className="border border-black rounded px-2 py-0.5 text-xs"
                                onClick={() => {
                                  // 只清除当前这一列的筛选；上方工具栏的“清除筛选”才清全部列
                                  const col = c.key
                                  setFilters(f => { const n = { ...f }; delete n[col]; return n })
                                  setFilterQuery(q => { const n = { ...q }; delete n[col]; return n })
                                  if (colorCol === col) {
                                    setColorBg(new Set())
                                    setColorFont(new Set())
                                    setColorCol(null)
                                  }
                                }}
                              >清除筛选</button>
                              <button className="border border-black rounded px-2 py-0.5 text-xs" onClick={() => setOpenCol(null)}>取消</button>
                              <button
                                className="bg-blue-600 text-white rounded px-2 py-0.5 text-xs"
                                onClick={() => setOpenCol(null)}
                              >确定</button>
                            </div>
                          </div>
                        )}
                      </th>
                    )
                  })}
                </tr>
              </thead>
            </table>
          </div>
          <table className="min-w-full text-sm" style={{ tableLayout: 'fixed', width: tableWidth, borderCollapse: 'collapse' }}>
            <colgroup>
              <col style={{ width: 48 }} />
              {cols.map(c => <col key={c.key} style={{ width: c.width || 100 }} />)}
            </colgroup>
            <tbody>
              {start > 0 && (
                <tr style={{ height: start * ROW_H }}>
                  <td colSpan={cols.length + 1} style={{ border: '1px solid #000', padding: 0 }} />
                </tr>
              )}
              {visible.map((r, i) => {
                const isRowSel = selectedRow === r.id && selectedCol == null
                const isMultiSel = selectedRows.has(r.id)
                const globalRowIdx = start + i
                return (
                  <tr key={r._renderKey ?? r.id} style={{ ...rowStyle(r), height: ROW_H }}>
                    <td
                      tabIndex={0}
                      onTouchStart={e => startLongPress(e, r, null)}
                      onTouchMove={moveLongPress}
                      onTouchEnd={clearLongPress}
                      onTouchCancel={clearLongPress}
                      onContextMenu={e => {
                        e.preventDefault()
                        e.stopPropagation()
                        openActionMenu(e.clientX, e.clientY, r, null)
                      }}
                      onMouseDown={(e) => {
                        e.stopPropagation()
                        if (editingCellRef.current) commitCellEdit()
                        if (e.ctrlKey || e.metaKey) {
                          setSelectedRows(prev => {
                            const s = new Set(prev)
                            if (s.has(r.id)) s.delete(r.id); else s.add(r.id)
                            return s
                          })
                        } else if (e.shiftKey && selectedRow != null) {
                          const a = allRows.findIndex(x => x.id === selectedRow)
                          const b = allRows.findIndex(x => x.id === r.id)
                          const [lo, hi] = a < b ? [a, b] : [b, a]
                          const s = new Set<number>()
                          for (let k = lo; k <= hi; k++) {
                            const rr = allRows[k]
                            if (rr && !rr._blank) s.add(rr.id)
                          }
                          setSelectedRows(s)
                        } else {
                          setSelectedRows(new Set([r.id]))
                          applySelection(r.id, null)
                        }
                        if (e.ctrlKey || e.metaKey || e.shiftKey) { selectedColRef.current = null; setSelectedCol(null) }
                        setRangeSel(null)
                        setAllSelected(false)
                        rootRef.current?.focus()
                      }}
                      style={{ border: '1px solid #000' }}
                      className={`p-1 text-xs text-gray-600 cursor-pointer ${isRowSel || isMultiSel ? orangeBox : ''}`}
                    >
                      {r._blank && !r._temp ? '' : start + i + 1}
                    </td>
                    {cols.map((c, ci) => {
                      const merge = r.data.__merge as any
                      const isTopLeft = merge && typeof merge === 'object' && merge.r1 === globalRowIdx && merge.c1 === ci
                      const inMergeRange = merge && typeof merge === 'object' && globalRowIdx >= merge.r1 && globalRowIdx <= merge.r2 && ci >= merge.c1 && ci <= merge.c2
                      if (inMergeRange && !isTopLeft) return null
                      const colSpan = isTopLeft ? (Number(merge.c2) - Number(merge.c1) + 1) : 1
                      const rowSpan = isTopLeft ? (Number(merge.r2) - Number(merge.r1) + 1) : 1
                      const isEditing = editingCell?.rowId === r.id && editingCell?.colKey === c.key
                      const isCellSel = selectedRow === r.id && selectedCol === c.key
                      const isColSel = selectedCol === c.key && selectedRow == null
                      const val = r.data[c.key]
                      const isStatusCol = c.key === 'col_status' || STATUS_EMOJIS.has(String(val ?? '').trim())
                      const inRange = rangeSel && globalRowIdx >= Math.min(rangeSel.rowA, rangeSel.rowB) && globalRowIdx <= Math.max(rangeSel.rowA, rangeSel.rowB) && ci >= Math.min(rangeSel.colA, rangeSel.colB) && ci <= Math.max(rangeSel.colA, rangeSel.colB)
                      return (
                        <td
                          key={c.key}
                          colSpan={colSpan}
                          rowSpan={rowSpan}
                          style={{ ...cellStyle(r, c.key), border: '1px solid #000' }}
                          className={`p-1 relative select-none ${isCellSel || isRowSel || isColSel || inRange ? orangeBox : ''}`}
                          onTouchStart={e => startLongPress(e, r, c.key)}
                          onTouchMove={moveLongPress}
                          onTouchEnd={clearLongPress}
                          onTouchCancel={clearLongPress}
                          onContextMenu={e => {
                            e.preventDefault()
                            e.stopPropagation()
                            openActionMenu(e.clientX, e.clientY, r, c.key)
                          }}
                          onMouseDown={(e) => {
                            if (e.button !== 0) return
                            e.stopPropagation()
                            // 状态列用原生下拉，不能阻止默认行为，否则手机/桌面都无法展开选择
                            if (isStatusCol) return
                            e.preventDefault()
                            if (e.shiftKey && selectedRow != null && selectedCol != null) {
                              const curRowIdx = allRows.findIndex(x => x.id === selectedRow)
                              const curColIdx = cols.findIndex(x => x.key === selectedCol)
                              setRangeSel({ rowA: curRowIdx, rowB: globalRowIdx, colA: curColIdx, colB: ci })
                              return
                            }
                            // 点到别的单元格时先把正在编辑的内容提交掉，避免编辑框残留、提交后又把选区拉回去
                            if (editingCellRef.current &&
                              (editingCellRef.current.rowId !== r.id || editingCellRef.current.colKey !== c.key)) {
                              commitCellEdit()
                            }
                            draggingRef.current = true
                            draggingStartRef.current = { row: globalRowIdx, col: ci }
                            didDragRef.current = false
                            // 记录点击前该单元格是否已被选中，用于“再次点击进入编辑”
                            clickedSelectedRef.current = selectedRow === r.id && selectedCol === c.key
                            document.body.style.userSelect = 'none'
                            applySelection(r.id, c.key)
                            setRangeSel({ rowA: globalRowIdx, rowB: globalRowIdx, colA: ci, colB: ci })
                            setAllSelected(false)
                            // 选中后显式聚焦这一格的输入代理：点的是同一格、或提交后焦点刚回到容器时，
                            // 输入框不会重新挂载、也就不会自动聚焦，不补这一步的话第一下按键会被吞掉
                            window.requestAnimationFrame(() => {
                              const el = rootRef.current?.querySelector(
                                `input[data-row-id="${r.id}"][data-col-key="${c.key}"]`,
                              ) as HTMLInputElement | null
                              if (el && document.activeElement !== el) el.focus({ preventScroll: true })
                            })
                          }}
                          onMouseEnter={() => {
                            if (!draggingRef.current || !draggingStartRef.current) return
                            const s = draggingStartRef.current
                            if (s.row !== globalRowIdx || s.col !== ci) didDragRef.current = true
                            setRangeSel({ rowA: s.row, rowB: globalRowIdx, colA: s.col, colB: ci })
                          }}
                          onMouseUp={() => {
                            const wasDragging = draggingRef.current
                            draggingRef.current = false
                            draggingStartRef.current = null
                            document.body.style.userSelect = ''
                            // 第一次点击只选中（便于复制），再次点击同一单元格才进入编辑
                            if (wasDragging && !didDragRef.current && !isStatusCol && !r._blank && clickedSelectedRef.current) {
                              startCellEdit(r, c.key)
                            }
                          }}
                          onDoubleClick={() => { if (!isStatusCol && r._blank) startCellEdit(r, c.key) }}
                          onClick={e => { e.stopPropagation() }}
                        >
                          {isStatusCol ? (
                            <select
                              disabled={readOnly}
                              value={String(r.data[c.key] ?? '')}
                              onChange={e => { void saveCell(r, c.key, e.target.value) }}
                              className="w-full bg-transparent outline-none"
                            >
                              <option value="">—</option>
                              <option value="✅">✅</option>
                              <option value="❌">❌</option>
                              <option value="🟢">🟢</option>
                            </select>
                          ) : (
                            <>
                            {/* 文字与输入框共用同一个单元格：编辑时文字隐身、由同一个输入框显示内容，
                                进入编辑不重建 DOM，输入时不会闪；非编辑时输入框透明，作为输入代理 */}
                            <span className={`block w-full truncate ${isEditing ? 'invisible' : ''}`} data-row-id={r.id} data-col-key={c.key}>
                              {!isEditing && remoteDrafts[draftKeyOf(r, c.key)] && remoteDrafts[draftKeyOf(r, c.key)] !== String(val ?? '')
                                ? <span className="text-blue-600 opacity-80">{remoteDrafts[draftKeyOf(r, c.key)]}</span>
                                : displayValue(c.key, val)}
                            </span>
                            {(isEditing || (captureEnabled && isCellSel && !readOnly)) && (
                              // 非受控输入：打字时不触发整表重渲染，拼音输入法也不会被打断
                              <input
                                ref={cellInputRef}
                                data-row-id={r.id}
                                data-col-key={c.key}
                                data-editing={isEditing ? '1' : undefined}
                                data-capture={isEditing ? undefined : '1'}
                                autoComplete="off"
                                spellCheck={false}
                                aria-label="单元格输入"
                                onBlur={commitCellEdit}
                                onChange={e => (isEditing
                                  ? handleEditorChange(e, r, c.key)
                                  : ((e.nativeEvent as any).isComposing || composingRef.current
                                    ? undefined
                                    : seedFromCapture(e.currentTarget, r.id, c.key)))}
                                onKeyDown={e => (isEditing ? handleEditorKeyDown(e, r, c.key) : handleCaptureKeyDown(e))}
                                onPaste={isEditing ? undefined : handleCellPaste}
                                onCompositionStart={() => {
                                  composingRef.current = true
                                  composingAtRef.current = Date.now()
                                  captureKeyAtRef.current = Date.now()
                                }}
                                onCompositionEnd={e => {
                                  composingRef.current = false
                                  const el = e.currentTarget
                                  captureKeyAtRef.current = Date.now()
                                  if (isEditing) {
                                    // 组合结束（选完字）立刻把完整内容同步给别人
                                    lastSentDraftRef.current = el.value
                                    pushDraft(draftRowId(r), c.key, el.value)
                                  } else {
                                    // change 事件紧随其后，这里等一拍兜底，输入法不触发 change 时也不会丢字
                                    window.setTimeout(() => { if (el.value) seedFromCapture(el, r.id, c.key) }, 0)
                                  }
                                }}
                                className={isEditing
                                  ? 'absolute inset-0 m-0 h-full w-full border-0 bg-transparent p-1 outline-none select-text [font:inherit] [color:inherit] [text-align:inherit]'
                                  : 'absolute inset-0 h-full w-full cursor-default overflow-hidden bg-transparent text-transparent caret-transparent outline-none'}
                                style={isEditing ? undefined : { opacity: 0 }}
                              />
                            )}
                            </>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
              {end < allRows.length - 1 && (
                <tr style={{ height: (allRows.length - end - 1) * ROW_H }}>
                  <td colSpan={cols.length + 1} style={{ border: '1px solid #000', padding: 0 }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {actionMenu && (
        <div className="fixed inset-0 z-[90] bg-black/10" onClick={() => setActionMenu(null)} onContextMenu={e => e.preventDefault()}>
          <div
            className="absolute w-60 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-2xl"
            style={{
              left: Math.max(8, Math.min(actionMenu.x, (typeof window !== 'undefined' ? window.innerWidth : 1024) - 256)),
              top: actionMenu.y,
            }}
            onClick={e => e.stopPropagation()}
          >
            <div className="truncate border-b border-slate-100 px-1 pb-2 pt-0.5 text-[14px] font-semibold text-slate-700">
              {actionMenu.colKey ? cols.find(col => col.key === actionMenu.colKey)?.label || '单元格' : '整行操作'}
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5 text-[13px] leading-none">
              <button className="whitespace-nowrap rounded-lg bg-slate-100 px-1.5 py-2.5 font-medium text-slate-700 transition active:bg-blue-100" onClick={() => { setActionMenu(null); copySelection() }}>复制</button>
              {!readOnly && <button className="whitespace-nowrap rounded-lg bg-slate-100 px-1.5 py-2.5 font-medium text-slate-700 transition active:bg-blue-100" onClick={() => void insertTodayDate()}>{new Date().getMonth() + 1}/{new Date().getDate()}</button>}
              {!readOnly && <button className="whitespace-nowrap rounded-lg bg-slate-100 px-1.5 py-2.5 font-medium text-slate-700 transition active:bg-blue-100" onClick={() => void insertLoanDateOffset(6)}>日6</button>}
              {!readOnly && <button className="whitespace-nowrap rounded-lg bg-slate-100 px-1.5 py-2.5 font-medium text-slate-700 transition active:bg-blue-100" onClick={() => void insertLoanDateOffset(7)}>日7</button>}
              {!readOnly && <button className="whitespace-nowrap rounded-lg bg-slate-100 px-1.5 py-2.5 font-medium text-slate-700 transition active:bg-blue-100" onClick={() => void pasteFromActionMenu()}>粘贴</button>}
              {!readOnly && <button className="whitespace-nowrap rounded-lg bg-red-50 px-1.5 py-2.5 font-medium text-red-600 transition active:bg-red-100" onClick={clearFromActionMenu}>清除</button>}
              {!readOnly && <button className="whitespace-nowrap rounded-lg bg-blue-600 px-1.5 py-2.5 font-medium text-white transition active:bg-blue-700" onClick={openMobileEditor}>修改</button>}
              <button className="whitespace-nowrap rounded-lg bg-slate-50 px-1.5 py-2.5 font-medium text-slate-400 transition active:bg-slate-100" onClick={() => setActionMenu(null)}>取消</button>
            </div>
          </div>
        </div>
      )}

      {mobileEdit && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <div className="text-base font-bold text-slate-800">修改{mobileEdit.colKey ? '单元格' : '整行'}内容</div>
                <div className="mt-0.5 text-xs text-slate-500">修改完成后点击保存</div>
              </div>
              <button className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-500" onClick={() => setMobileEdit(null)}>关闭</button>
            </div>
            <div className="space-y-4 overflow-auto p-5">
              {Object.keys(mobileEdit.drafts).map(key => {
                const col = cols.find(item => item.key === key)
                return (
                  <label key={key} className="block text-[14px]">
                    <span className="mb-1.5 block font-semibold text-slate-700">{col?.label || key}</span>
                    <textarea
                      rows={mobileEdit.colKey ? 4 : 2}
                      autoFocus={mobileEdit.colKey === key}
                      value={mobileEdit.drafts[key]}
                      // 拼音组合期间不回写 state，避免手机端输入法首字母被吞
                      onChange={e => { if (composingRef.current) return; const v = e.target.value; setMobileEdit(prev => prev ? { ...prev, drafts: { ...prev.drafts, [key]: v } } : prev) }}
                      onCompositionStart={() => { composingRef.current = true; composingAtRef.current = Date.now() }}
                      onCompositionEnd={e => {
                        composingRef.current = false
                        const v = (e.target as HTMLTextAreaElement).value
                        setMobileEdit(prev => prev ? { ...prev, drafts: { ...prev.drafts, [key]: v } } : prev)
                      }}
                      className="w-full resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-[16px] leading-6 text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </label>
                )
              })}
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <button className="rounded-xl border border-slate-300 py-3 text-[15px] font-medium text-slate-600" onClick={() => setMobileEdit(null)}>取消</button>
              <button className="rounded-xl bg-blue-600 py-3 text-[15px] font-semibold text-white active:bg-blue-700" onClick={() => void saveMobileEditor()}>保存修改</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const COLOR_NAMES: Record<string, string> = {
  '#FFFFFF': '白', '#C00000': '深红', '#FF0000': '红', '#FFC000': '橙',
  '#FFFF00': '黄', '#92D050': '浅绿', '#00B050': '绿', '#00B0F0': '浅蓝',
  '#0070C0': '蓝', '#002060': '深蓝', '#7030A0': '紫', '#000000': '黑',
}

function ColorPicker({ label, onPick }: { label: string; onPick: (c: string) => void }) {
  return (
    <div className="flex items-center gap-1 border border-black rounded px-2 py-0.5">
      <span className="text-xs text-gray-500">{label}</span>
      {COLOR_PALETTE.map(c => (
        <button
          key={c}
          onClick={() => onPick(c)}
          className="w-6 h-6 rounded border border-black flex items-center justify-center text-[10px]"
          style={{ backgroundColor: c }}
          title={COLOR_NAMES[c] || c}
        >
          <span style={{ color: c === '#FFFFFF' || c === '#FFFF00' ? '#000' : '#fff' }}>
            {COLOR_NAMES[c] || c}
          </span>
        </button>
      ))}
    </div>
  )
}
