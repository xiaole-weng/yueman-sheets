'use client'
import { useEffect } from 'react'

export default function HideSidebar({ username }: { username: string }) {
  useEffect(() => {
    const aside = document.getElementById('app-sidebar')
    const main = document.getElementById('app-main')
    const parent = main?.parentElement
    if (aside) aside.style.display = 'none'
    if (parent) {
      parent.style.display = 'block'
    }
    if (main) {
      main.style.width = '100%'
      main.style.padding = '0'
    }

    let bar = document.getElementById('file-detail-bar')
    if (!bar) {
      bar = document.createElement('div')
      bar.id = 'file-detail-bar'
      bar.style.cssText = 'height:48px;background:linear-gradient(90deg,#1e3a8a,#1d4ed8);color:#fff;display:flex;align-items:center;padding:0 16px;font-size:14px;font-weight:500;width:100%;'
      main?.parentElement?.insertBefore(bar, main)
    }
    bar.textContent = username || '用户'

    return () => {
      if (aside) aside.style.display = ''
      if (parent) parent.style.display = ''
      if (main) {
        main.style.width = ''
        main.style.padding = ''
      }
      bar?.remove()
    }
  }, [username])

  return null
}