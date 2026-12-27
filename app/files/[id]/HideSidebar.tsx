'use client'
import { useEffect } from 'react'

export default function HideSidebar({ username }: { username: string }) {
  useEffect(() => {
    const aside = document.getElementById('app-sidebar')
    const main = document.getElementById('app-main')
    const parent = main?.parentElement
    if (aside) aside.style.display = 'none'
    if (parent) parent.style.display = 'block'
    if (main) {
      main.style.width = '100%'
      main.style.padding = '0'
    }
    return () => {
      if (aside) aside.style.display = ''
      if (parent) parent.style.display = ''
      if (main) {
        main.style.width = ''
        main.style.padding = ''
      }
    }
  }, [username])
  return null
}