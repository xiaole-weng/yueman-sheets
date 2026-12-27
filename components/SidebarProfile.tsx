'use client'

import { useRef, useState } from 'react'

export default function SidebarProfile({
  username,
  role,
  initialAvatar,
}: {
  username: string
  role: string
  initialAvatar: string | null
}) {
  const [avatar, setAvatar] = useState(initialAvatar || '/icon.ico')
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const roleLabel = role === 'super_admin' ? '超级管理员' : role === 'admin' ? '管理员' : '普通用户'

  async function onUpload(file?: File) {
    if (!file) return
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/auth/avatar', { method: 'POST', body: form })
      const data: any = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || '头像上传失败')
      setAvatar(data.avatarData)
    } catch (e: any) {
      alert(e?.message || '头像上传失败，请重试')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="w-full flex flex-col items-center gap-2 text-center">
      <img
        src={avatar}
        alt={`${username}的头像`}
        className="w-20 h-20 rounded-2xl object-cover border-2 border-green-100 bg-slate-100 shadow-md"
      />
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={e => void onUpload(e.target.files?.[0])}
      />
      <button
        type="button"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
        className="text-xs font-semibold text-green-700 hover:text-green-900 disabled:opacity-50"
      >
        {uploading ? '上传中…' : '更换头像'}
      </button>
      <div className="text-lg leading-7 font-bold text-black break-all">{username}</div>
      <div className="inline-flex px-2.5 py-0.5 rounded-full bg-green-50 text-green-700 text-xs font-semibold">
        {roleLabel}
      </div>
    </div>
  )
}
