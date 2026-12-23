'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useSession, can } from '@/lib/session';
import { cn } from '@/lib/utils';
import { SETTINGS_AREAS } from './_components/nav';

/** Settings sub-navigation: a side list on desktop, a scrolling strip on phones. The home page (SCR-57) has its own cards. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { me } = useSession();
  if (pathname === '/settings') return <>{children}</>;
  const areas = SETTINGS_AREAS.filter((a) => can(me, a.perms));
  return (
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6">
      <nav aria-label="Settings" className="mb-4 lg:mb-0">
        <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:sticky lg:top-4 lg:flex-col lg:overflow-visible lg:pb-0">
          <li className="hidden lg:block">
            <Link href="/settings" className="block rounded-control px-2.5 py-1.5 text-xs font-semibold text-fg-subtle uppercase hover:text-fg">
              Settings
            </Link>
          </li>
          {areas.map((a) => {
            const on = pathname === a.href || pathname.startsWith(`${a.href}/`);
            return (
              <li key={a.href} className="shrink-0">
                <Link
                  href={a.href}
                  aria-current={on ? 'page' : undefined}
                  className={cn(
                    'flex h-8 items-center gap-2 whitespace-nowrap rounded-control px-2.5 text-[13px] capitalize font-medium text-fg-muted transition-colors duration-100 hover:bg-surface-2 hover:text-fg',
                    'aria-[current=page]:bg-accent-soft aria-[current=page]:text-fg',
                  )}
                >
                  <a.icon className="size-4 shrink-0" aria-hidden />
                  {a.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
