import { NextRequest } from 'next/server'
import * as XLSX from 'xlsx'
import JSZip from 'jszip'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

const MAX_PARSE_SIZE = 10 * 1024 * 1024

function extractConditionsFromXml(xml: string) {
  const conditions: any[] = []
  const cfRegex = /<conditionalFormatting[^>]*sqref="([^"]+)"[^>]*>([\s\S]*?)<\/conditionalFormatting>/g
  let m
  while ((m = cfRegex.exec(xml))) {
    const ref = m[1]
    const body = m[2]
    const ruleRegex = /<cfRule[^>]*type="([^"]+)"[^>]*>([\s\S]*?)<\/cfRule>/g
    let r
    while ((r = ruleRegex.exec(body))) {
      const type = r[1]
      const ruleBody = r[2]
      const formulas: string[] = []
      const fRegex = /<formula>([\s\S]*?)<\/formula>/g
      let f
      while ((f = fRegex.exec(ruleBody))) formulas.push(f[1])
      conditions.push({ ref, type, formulae: formulas })
    }
  }
  return conditions
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requireUser()
    const id = Number(params.id)

    const file = await prisma.excelFile.findUnique({ where: { id } })
    if (!file || file.deletedAt) return Response.json({ error: '不存在' }, { status: 404 })
    if (user.role === 'user' && file.ownerId !== user.id) return Response.json({ error: '无权限' }, { status: 403 })
    if (!file.data) return Response.json({ error: '缺少原文件' }, { status: 400 })
    if (file.size > MAX_PARSE_SIZE) return Response.json({ error: '文件超过 10MB，不支持在线解析' }, { status: 400 })

    const existing = await prisma.excelSheet.count({ where: { fileId: file.id } })
    if (existing > 0) {
      await prisma.excelFile.update({ where: { id }, data: { parsed: true } })
      return Response.json({ ok: true, alreadyParsed: true })
    }

    const buf = Buffer.from(new Uint8Array(file.data))
    const wb = XLSX.read(buf, { type: 'buffer', dense: true, cellFormula: false, cellHTML: false })

    let conditions: any[] = []
    try {
      const zip = await JSZip.loadAsync(buf)
      const sheetFile = Object.keys(zip.files).find(p => /^xl\/worksheets\/sheet1\.xml$/.test(p))
      if (sheetFile) {
        const xml = await zip.files[sheetFile].async('string')
        conditions = extractConditionsFromXml(xml)
      }
    } catch (e) {
      console.warn('条件格式 XML 解析失败:', e)
    }

    const result: any[] = []

    for (let si = 0; si < wb.SheetNames.length; si++) {
      const sheetName = wb.SheetNames[si]
      const ws: any = wb.Sheets[sheetName]
      if (!ws) continue

      const aoa: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true })
      if (!aoa.length) continue

      const headers = aoa[0].map((h, idx) => {
        const v = String(h ?? '').trim()
        return v || `列${idx + 1}`
      })
      const columns = headers.map((label, idx) => ({ key: `col_${idx}`, label }))

      const rows: any[] = []
      for (let r = 1; r < aoa.length; r++) {
        const line = aoa[r]
        if (!line || !line.some(v => String(v ?? '').trim() !== '')) continue
        const obj: Record<string, any> = {}
        columns.forEach((c, idx) => {
          obj[c.key] = line[idx] ?? ''
        })
        rows.push(obj)
      }

      const merges: string[] = []
      ;(ws['!merges'] || []).forEach((m: any) => {
        merges.push(XLSX.utils.encode_range(m))
      })

      const colWidths: Record<string, number> = {}
      ;(ws['!cols'] || []).forEach((c: any, idx: number) => {
        if (c && c.wch) colWidths[`col_${idx}`] = c.wch
      })

      const sheet = await prisma.excelSheet.create({
        data: {
          fileId: file.id,
          name: sheetName,
          columns,
          merges,
          colWidths,
          conditions: si === 0 ? conditions : [],
          autoFilter: ws['!autofilter'] ? { ref: ws['!autofilter'].ref } : null,
          sortOrder: si,
        },
      })

      const data = rows.map(obj => ({ sheetId: sheet.id, data: obj }))
      if (data.length) {
        const chunk = 500
        for (let i = 0; i < data.length; i += chunk) {
          await prisma.excelRow.createMany({ data: data.slice(i, i + chunk) })
        }
      }

      result.push({ sheet: sheetName, rows: data.length })
    }

    await prisma.excelFile.update({ where: { id }, data: { parsed: true } })
    return Response.json({ ok: true, result })
  } catch (e: any) {
    console.error('parse error:', e)
    return Response.json({ error: e?.message || '解析失败' }, { status: 500 })
  }
}