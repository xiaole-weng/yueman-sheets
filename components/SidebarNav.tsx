'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

type MenuItem = {
  label: string
  href: string
  newTab: boolean
}

export default function SidebarNav({ items, showAdmin }: { items: MenuItem[]; showAdmin: boolean }) {
  const pathname = usePathname()
  const links: MenuItem[] = showAdmin
    ? [...items, { label: '管理', href: '/admin', newTab: false }]
    : items

  return (
    <nav className="flex-1 overflow-y-auto px-3 py-5">
      <div className="px-2 pb-3 text-xs font-bold tracking-[0.18em] text-slate-500">工作空间</div>
      <div className="space-y-2">
        {links.map(item => {
          const active = !item.newTab && (item.href === '/' ? pathname === '/' : pathname.startsWith(item.href))
          const className = `block w-full rounded-lg border px-4 py-3 text-base leading-6 font-bold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
            active
              ? 'border-green-400 bg-green-300 text-green-950 shadow-sm'
              : 'border-green-100/70 bg-green-50/70 text-black hover:border-green-300 hover:bg-green-200 hover:text-green-950'
          }`

          if (item.newTab) {
            return (
              <a
                key={item.href}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={e => {
                  // 明确在新标签页打开，避免个别浏览器在同一页签跳转
                  e.preventDefault()
                  window.open(item.href, '_blank', 'noopener,noreferrer')
                }}
                className={className}
              >
                {item.label}
              </a>
            )
          }

          return (
            <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined} className={className}>
              {item.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
