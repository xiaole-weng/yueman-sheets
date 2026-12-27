'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

const OWNER_LOCK = 'yueman-home-owner'
const OWNER_KEY = 'wb_home_owner'
const CHANNEL_NAME = 'yueman-auth'
const LOGOUT_KEY = 'wb_logout_signal'
const LOGOUT_DELAY = 8000

export default function TabSessionGuard() {
  const pathname = usePathname()
  const pathnameRef = useRef(pathname)
  const isOwnerRef = useRef(false)
  const hadOwnerRef = useRef(false)
  const missingSinceRef = useRef(0)
  const lastAliveRef = useRef(0)
  const loggingOutRef = useRef(false)
  const releaseRef = useRef<(() => void) | null>(null)
  const becomeOwnerRef = useRef<() => void>(() => {})

  useEffect(() => {
    pathnameRef.current = pathname
    if (pathname === '/') becomeOwnerRef.current()
  }, [pathname])

  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setInterval> | null = null
    const channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(CHANNEL_NAME)
      : null

    function forceLogout(broadcast: boolean) {
      if (disposed || loggingOutRef.current) return
      loggingOutRef.current = true
      if (broadcast) {
        channel?.postMessage({ type: 'logout' })
        try { localStorage.setItem(LOGOUT_KEY, String(Date.now())) } catch {}
      }
      try { sessionStorage.removeItem(OWNER_KEY) } catch {}
      fetch('/api/auth/logout', { method: 'POST', keepalive: true })
        .catch(() => {})
        .finally(() => { window.location.replace('/login') })
    }

    function markOwnerAlive() {
      hadOwnerRef.current = true
      missingSinceRef.current = 0
      lastAliveRef.current = Date.now()
    }

    if (channel) {
      channel.onmessage = event => {
        if (event.data?.type === 'logout') forceLogout(false)
        if (event.data?.type === 'owner-alive') markOwnerAlive()
      }
    }

    function onStorage(event: StorageEvent) {
      if (event.key === LOGOUT_KEY && event.newValue) forceLogout(false)
    }
    window.addEventListener('storage', onStorage)

    function becomeOwner() {
      if (disposed || isOwnerRef.current) return
      if (!navigator.locks) {
        // 不支持 Web Locks 的浏览器使用 BroadcastChannel 心跳
        isOwnerRef.current = true
        markOwnerAlive()
        try { sessionStorage.setItem(OWNER_KEY, '1') } catch {}
        channel?.postMessage({ type: 'owner-alive' })
        return
      }
      void navigator.locks.request(OWNER_LOCK, { ifAvailable: true }, lock => {
        if (!lock || disposed) return
        isOwnerRef.current = true
        markOwnerAlive()
        try { sessionStorage.setItem(OWNER_KEY, '1') } catch {}
        channel?.postMessage({ type: 'owner-alive' })

        // 锁由首页标签页持有，站内跳转不释放，关闭标签页时浏览器自动释放
        return new Promise<void>(resolve => {
          releaseRef.current = () => {
            isOwnerRef.current = false
            releaseRef.current = null
            resolve()
          }
        })
      }).catch(() => {})
    }
    becomeOwnerRef.current = becomeOwner

    let shouldOwn = false
    try { shouldOwn = sessionStorage.getItem(OWNER_KEY) === '1' } catch {}
    if (pathnameRef.current === '/' || shouldOwn) becomeOwner()

    async function checkOwner() {
      if (disposed || loggingOutRef.current) return
      if (isOwnerRef.current) {
        channel?.postMessage({ type: 'owner-alive' })
        return
      }

      if (navigator.locks) {
        try {
          const state = await navigator.locks.query()
          const held = Boolean(state.held?.some(lock => lock.name === OWNER_LOCK))
          if (held) {
            markOwnerAlive()
            return
          }
        } catch {}
      } else if (lastAliveRef.current && Date.now() - lastAliveRef.current < LOGOUT_DELAY) {
        return
      }

      // 只有确认首页曾打开过才监控，避免直接打开文件页被误退出
      if (!hadOwnerRef.current) return
      if (!missingSinceRef.current) {
        missingSinceRef.current = Date.now()
        return
      }
      // 给首页刷新和整页跳转留出恢复时间
      if (Date.now() - missingSinceRef.current > LOGOUT_DELAY) forceLogout(true)
    }

    timer = setInterval(() => { void checkOwner() }, 2000)
    void checkOwner()

    return () => {
      disposed = true
      if (timer) clearInterval(timer)
      releaseRef.current?.()
      releaseRef.current = null
      becomeOwnerRef.current = () => {}
      window.removeEventListener('storage', onStorage)
      channel?.close()
    }
  }, [])

  return null
}
