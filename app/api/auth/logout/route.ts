import { NextRequest } from 'next/server'
import { cookies } from 'next/headers'

export async function POST(req: NextRequest) {
  cookies().delete('wb_session')

  const ct = req.headers.get('content-type') || ''
  const isForm = ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')
  if (isForm) {
    return Response.redirect(new URL('/login', req.url), 303)
  }
  return Response.json({ ok: true })
}