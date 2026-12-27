'use client'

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
          return (
            <a
              key={item.href}
              href={item.href}
              target={item.newTab ? '_blank' : undefined}
              rel={item.newTab ? 'noopener noreferrer' : undefined}
              aria-current={active ? 'page' : undefined}
              className={`block w-full rounded-lg border px-4 py-3 text-base leading-6 font-bold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
                active
                  ? 'border-green-400 bg-green-300 text-green-950 shadow-sm'
                  : 'border-green-100/70 bg-green-50/70 text-black hover:border-green-300 hover:bg-green-200 hover:text-green-950'
              }`}
            >
              {item.label}
            </a>
          )
        })}
      </div>
    </nav>
  )
}
