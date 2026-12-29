import { prisma } from './db'

export const OFFICE_TYPES = ['doc', 'sheet', 'slides'] as const
export type OfficeType = (typeof OFFICE_TYPES)[number]

export function isOfficeType(v: any): v is OfficeType {
  return OFFICE_TYPES.includes(v)
}

export const TYPE_LABELS: Record<OfficeType, string> = {
  doc: '文字文档',
  sheet: '表格',
  slides: '演示文稿',
}

export function columnLabel(index: number) {
  let n = index
  let s = ''
  while (n >= 0) {
    s = String.fromCharCode(65 + (n % 26)) + s
    n = Math.floor(n / 26) - 1
  }
  return s
}

export const OFFICE_COLUMNS = Array.from({ length: 26 }).map((_, i) => ({
  key: `col_${i}`,
  label: columnLabel(i),
  width: 120,
}))

export function defaultTitle(type: OfficeType) {
  if (type === 'doc') return '未命名文档'
  if (type === 'sheet') return '未命名表格'
  return '未命名演示'
}

export function defaultContent(type: OfficeType): any {
  if (type === 'doc') {
    return { html: '<h1>未命名文档</h1><p>在这里开始输入内容…</p>' }
  }
  if (type === 'slides') {
    return {
      slides: [
        {
          id: 'slide_1',
          background: '#FFFFFF',
          elements: [
            {
              id: 'el_1', x: 110, y: 165, w: 740, h: 120,
              text: '演示文稿标题', fontSize: 44, bold: true,
              color: '#1F2937', align: 'center',
            },
            {
              id: 'el_2', x: 160, y: 300, w: 640, h: 80,
              text: '双击文字即可编辑', fontSize: 22, bold: false,
              color: '#64748B', align: 'center',
            },
          ],
        },
      ],
    }
  }
  return {}
}

/** 表格类文档复用现有 ExcelSheet/ExcelRow 存储，编辑能力与文件页一致 */
export async function createOfficeSheet(ownerId: number, title: string) {
  let file = await prisma.excelFile.findFirst({
    where: { ownerId, fileName: '__office__', deletedAt: null },
  })
  if (!file) {
    file = await prisma.excelFile.create({
      data: {
        ownerId,
        fileName: '__office__',
        fileType: 'virtual',
        parseStatus: 'done',
        parsed: true,
      },
    })
  }
  const sheet = await prisma.excelSheet.create({
    data: {
      fileId: file.id,
      name: title || '工作表1',
      columns: OFFICE_COLUMNS as any,
    },
  })
  return sheet.id
}
