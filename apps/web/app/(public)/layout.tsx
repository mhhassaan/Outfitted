import type { ReactNode } from 'react';
import { AuthBackdrop } from '@/components/brand/auth-backdrop';
import { DemoBanner } from '@/components/shell/demo-banner';

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <AuthBackdrop />
      <DemoBanner />
      <main className="flex flex-1 items-center justify-center p-4">{children}</main>
    </div>
  );
}
