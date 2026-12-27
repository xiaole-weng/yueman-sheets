'use client'

import { useEffect } from 'react'

const TAB_KEY = 'wb_tab_active'

export default function TabSessionGuard() {
  useEffect(() => {
    let hasMarker = false
    try {
      hasMarker = sessionStorage.getItem(TAB_KEY) === '1'
      if (hasMarker) return

      // 同站点内新开的标签页允许继续使用当前登录
      const referrer = document.referrer || ''
      if (referrer) {
        try {
          if (new URL(referrer).origin === window.location.origin) {
            sessionStorage.setItem(TAB_KEY, '1')
            return
          }
        } catch {}
      }
    } catch {
      // 浏览器不支持 sessionStorage 时不强制退出，避免死循环
      return
    }

    if (hasMarker) return
    // 直接重新打开网页：退出登录并回到登录页
    fetch('/api/auth/logout', { method: 'POST' })
      .catch(() => {})
      .finally(() => { window.location.replace('/login') })
  }, [])

  return null
}
