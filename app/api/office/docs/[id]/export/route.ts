import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { canEdit, requireUser } from '@/lib/auth'

function escapeHtml(s: any) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function safeName(name: string) {
  return (name || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)
}

function cellText(v: any): string {
  if (v == null) return ''
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v === 'object') {
    if ('text' in v) return String((v as any).text ?? '')
    if ('result' in v) return cellText((v as any).result)
    if (Array.isArray((v as any).richText)) {
      return (v as any).richText.map((t: any) => t.text || '').join('')
    }
  }
  return String(v)
}

function csvCell(v: string) {
  return '"' + v.replace(/"/g, '""') + '"'
}

function docHtml(title: string, body: string) {
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body { font-family: "宋体", "SimSun", "Microsoft YaHei", serif; font-size: 16px; line-height: 1.8; color: #1f2937; margin: 48px; }
  h1 { font-size: 28px; } h2 { font-size: 24px; } h3 { font-size: 20px; }
  img { max-width: 100%; } table { border-collapse: collapse; } td, th { border: 1px solid #999; padding: 4px 8px; }
</style></head><body>${body || ''}</body></html>`
}

function slidesHtml(title: string, slides: any[]) {
  const sections = (slides || []).map((s: any) => {
    const els = (s.elements || []).map((el: any) => {
      const style = [
        'position:absolute',
        `left:${Number(el.x) || 0}px`, `top:${Number(el.y) || 0}px`,
        `width:${Number(el.w) || 100}px`, `height:${Number(el.h) || 40}px`,
        `font-size:${Number(el.fontSize) || 24}px`,
        `font-weight:${el.bold ? 700 : 400}`,
        `color:${el.color || '#1f2937'}`,
        `text-align:${el.align || 'left'}`,
        'white-space:pre-wrap', 'overflow:hidden', 'box-sizing:border-box', 'padding:4px 8px',
      ].join(';')
      return `<div style="${style}">${escapeHtml(el.text)}</div>`
    }).join('')
    return `<section class="slide" style="background:${escapeHtml(s.background || '#fff')}">${els}</section>`
  }).join('')

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body { margin: 0; padding: 24px; background: #f1f5f9; font-family: "Microsoft YaHei", sans-serif; }
  .slide { position: relative; width: 960px; height: 540px; margin: 0 auto 24px; box-shadow: 0 6px 24px rgba(15,23,42,.18); overflow: hidden; }
  @media print { body { background: #fff; padding: 0; } .slide { box-shadow: none; page-break-after: always; margin: 0; } }
</style></head><body>${sections}</body></html>`
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const user = await requireUser()
  const id = Number(params.id)
  const doc = await prisma.officeDoc.findUnique({ where: { id } })
  if (!doc || doc.deletedAt) return Response.json({ error: '文档不存在' }, { status: 404 })
  if (!canEdit(user, doc.ownerId)) return Response.json({ error: '无权限' }, { status: 403 })

  const content: any = doc.content || {}

  if (doc.type === 'doc') {
    return new Response(docHtml(doc.title, content.html || ''), {
      headers: {
        'Content-Type': 'application/msword; charset=utf-8',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName(doc.title) + '.doc')}`,
      },
    })
  }

  if (doc.type === 'slides') {
    return new Response(slidesHtml(doc.title, content.slides || []), {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName(doc.title) + '.html')}`,
      },
    })
  }

  if (!doc.sheetId) return Response.json({ error: '表格尚未创建' }, { status: 404 })
  const sheet = await prisma.excelSheet.findUnique({ where: { id: doc.sheetId } })
  if (!sheet) return Response.json({ error: '表格不存在' }, { status: 404 })
  const columns: any[] = Array.isArray(sheet.columns) ? (sheet.columns as any[]) : []
  const rows = await prisma.excelRow.findMany({
    where: { sheetId: doc.sheetId },
    orderBy: { rowIndex: 'asc' },
    take: 5000,
  })

  const lines = [columns.map(c => csvCell(c.label ?? c.key)).join(',')]
  for (const row of rows) {
    const data: any = row.data || {}
    lines.push(columns.map(c => csvCell(cellText(data[c.key]))).join(','))
  }
  const csv = '\uFEFF' + lines.join('\r\n')

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName(doc.title) + '.csv')}`,
    },
  })
}
