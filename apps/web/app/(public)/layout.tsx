import type { ReactNode } from 'react';
import { DemoBanner } from '@/components/shell/demo-banner';

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <DemoBanner />
      <main className="flex flex-1 items-center justify-center p-4">{children}</main>
    </div>
  );
}
