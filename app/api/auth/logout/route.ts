import { cookies } from 'next/headers'
export async function POST() { cookies().delete('wb_session'); return Response.json({ ok: true }) }