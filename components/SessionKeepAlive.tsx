'use client'
import { useEffect } from 'react'

// 有操作时最多每 10 分钟续期一次，避免每次点击都请求接口
const REFRESH_INTERVAL = 10 * 60 * 1000
// 点击、输入、滚动、滚轮、触摸都算“有操作”
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'input', 'touchstart', 'wheel', 'scroll']

export default function SessionKeepAlive() {
  useEffect(() => {
    let lastRefresh = Date.now()
    let sending = false
    let redirected = false

    function redirectToLogin() {
      if (redirected) return
      redirected = true
      const here = window.location.pathname + window.location.search
      const target = here && here !== '/' ? `/login?redirect=${encodeURIComponent(here)}` : '/login'
      window.location.replace(target)
    }

    function refresh() {
      if (sending) return
      sending = true
      lastRefresh = Date.now()
      fetch('/api/auth/refresh', { method: 'POST', cache: 'no-store' })
        .catch(() => {})
        .finally(() => { sending = false })
    }

    function onActivity() {
      if (Date.now() - lastRefresh < REFRESH_INTERVAL) return
      refresh()
    }

    ACTIVITY_EVENTS.forEach(name =>
      window.addEventListener(name, onActivity, { passive: true, capture: true }),
    )

    // 全站兜底：任何接口返回 401 说明令牌确实过期了（连续 12 小时没有任何操作），
    // 这时候所有标签页（含首页）统一回登录页，避免页面停在旧状态继续空转。
    const originalFetch = window.fetch
    window.fetch = (async (input: any, init?: any) => {
      const res = await originalFetch(input, init)
      if (res.status === 401) {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : ''
        // 登录接口的 401 是“账号或密码错误”，不能跳转
        if (!url.includes('/api/auth/login') && !url.includes('/api/auth/logout')) redirectToLogin()
      }
      return res
    }) as typeof fetch

    return () => {
      ACTIVITY_EVENTS.forEach(name =>
        window.removeEventListener(name, onActivity, { capture: true } as any),
      )
      window.fetch = originalFetch
    }
  }, [])

  return null
}
