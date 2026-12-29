'use client'
import { useEffect } from 'react'

// 在线状态心跳：打开页面期间每 20 秒上报一次，首页据此显示在线用户
export default function OnlineHeartbeat() {
  useEffect(() => {
    let alive = true
    async function beat() {
      try { await fetch('/api/online', { method: 'POST' }) } catch {}
    }
    void beat()
    const timer = setInterval(() => { if (alive) void beat() }, 20000)
    // 关页面时立刻下线，不让“已关闭的人”继续显示为在线
    const offline = () => {
      try { void fetch('/api/online', { method: 'DELETE', keepalive: true }) } catch {}
    }
    window.addEventListener('pagehide', offline)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener('pagehide', offline)
      offline()
    }
  }, [])
  return null
}
