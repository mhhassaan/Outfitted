'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { Drawer, ErrorState, NoAccess, Skeleton } from '@/components/ui';
import { useSession } from '@/lib/session';
import { CommandMenu } from './command-menu';
import { NavigationProgress } from './navigation-progress';
import { ApproverBanner } from './approver-banner';
import { DemoBanner } from './demo-banner';
import { Brand, NavList } from './sidebar';
import { TopBar } from './topbar';

/** Admin areas opened by URL: the page shows the plain no-access screen unless the API menu offers the area (EMP-04). */
const GUARDED: readonly { prefix: string; key: string }[] = [
  { prefix: '/settings', key: 'settings' },
  { prefix: '/fulfilment', key: 'fulfilment' },
  { prefix: '/audit', key: 'audit' },
  { prefix: '/purchases', key: 'purchases' },
];

/**
 * Sidebar from the API menu: 240 px on desktop, icons only on tablet, drawer on phone (UI-001). The shell stays hidden
 * while the account must change its password (UI-025) and sends every route to SCR-98.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { me, isLoading, error, refetch } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [nav, setNav] = useState(false);
  const [cmd, setCmd] = useState(false);
  useEffect(() => setNav(false), [pathname]);
  useEffect(() => {
    if (me?.mustChangePassword) router.replace(`/first-login/password?returnTo=${encodeURIComponent(pathname)}`);
  }, [me?.mustChangePassword, pathname, router]);

  if (isLoading || me?.mustChangePassword) {
    return (
      <div className="flex min-h-dvh">
        <div className="hidden w-60 border-r border-border bg-surface p-3 lg:block">
          <Skeleton className="mb-4 h-6 w-28" />
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="mb-2 h-7 w-full" />
          ))}
        </div>
        <div className="flex-1 p-6">
          <Skeleton className="h-7 w-48" />
        </div>
      </div>
    );
  }
  if (error || !me) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <ErrorState title="Could not load your session" error={error} onRetry={() => void refetch()} />
      </div>
    );
  }
  const guard = GUARDED.find((g) => pathname === g.prefix || pathname.startsWith(`${g.prefix}/`));
  const denied = !!guard && !me.menu.some((m) => m.key === guard.key);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[70] focus:m-2 focus:rounded-control focus:bg-accent focus:px-3 focus:py-1.5 focus:text-accent-fg">
        Skip to content
      </a>
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      <DemoBanner />
      <ApproverBanner />
      <div className="flex min-h-0 flex-1">
        <aside className="sticky top-0 hidden h-dvh w-14 shrink-0 flex-col overflow-y-auto border-r border-border bg-surface sm:flex lg:w-60" aria-label="Sidebar">
          <div className="lg:hidden">
            <Brand compact />
          </div>
          <div className="hidden lg:block">
            <Brand />
          </div>
          <div className="lg:hidden">
            <NavList menu={me.menu} compact />
          </div>
          <div className="hidden lg:block">
            <NavList menu={me.menu} />
          </div>
        </aside>
        <Drawer open={nav} onOpenChange={setNav} side="left" title="Navigation" hideTitle>
          <Brand />
          <NavList menu={me.menu} onNavigate={() => setNav(false)} />
        </Drawer>
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar me={me} onOpenNav={() => setNav(true)} onOpenCommand={() => setCmd(true)} />
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none sm:p-6">
            {denied ? <NoAccess /> : children}
          </main>
        </div>
      </div>
      <CommandMenu me={me} menu={me.menu} open={cmd} onOpenChange={setCmd} />
    </div>
  );
}
