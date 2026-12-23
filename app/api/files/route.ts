import { NextRequest } from 'next/server'
import JSZip from 'jszip'
import { prisma } from '@/lib/db'
import { requireUser } from '@/lib/auth'

export async function GET() {
  const user = await requireUser()
  const where: any = { deletedAt: null }
  if (user.role === 'user') where.ownerId = user.id
  const files = await prisma.excelFile.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, fileName: true, fileType: true, size: true,
      parsed: true, parseStatus: true, parseError: true, createdAt: true,
      sheets: { select: { id: true, name: true } },
    },
  })
  return Response.json({ files })
}

export async function POST(req: NextRequest) {
  const user = await requireUser()
  const form = await req.formData()
  const file = form.get('file') as File
  if (!file) return Response.json({ error: '未选择文件' }, { status: 400 })

  let buf = Buffer.from(await file.arrayBuffer())
  let fileName = file.name
  const lower = file.name.toLowerCase()
  let isXlsx = lower.endsWith('.xlsx') || lower.endsWith('.xls')

  // 如果上传 zip，自动找里面的第一个 xlsx/xls 解压作为主文件
  if (lower.endsWith('.zip')) {
    try {
      const zip = await JSZip.loadAsync(buf)
      const candidates = Object.values(zip.files).filter(f => !f.dir && /\.(xlsx|xls)$/i.test(f.name))
      if (candidates.length > 0) {
        const target = candidates[0]
        const innerBuf = await target.async('nodebuffer')
        buf = innerBuf
        fileName = target.name.split('/').pop() || target.name
        isXlsx = true
      }
    } catch (e) {
      return Response.json({ error: 'zip 解析失败' }, { status: 400 })
    }
  }

  const excelFile = await prisma.excelFile.create({
    data: {
      ownerId: user.id,
      fileName,
      fileType: isXlsx ? 'xlsx' : 'archive',
      size: buf.length,
      data: buf,
      parsed: false,
      parseStatus: isXlsx ? 'pending' : 'done',
    },
  })

  return Response.json({ ok: true, fileId: excelFile.id, parseStatus: excelFile.parseStatus })
}