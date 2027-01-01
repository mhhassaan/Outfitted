import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';

/** Plain centred card for public and first-login screens. */
export function AuthCard({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="w-full max-w-sm">
      <Logo className="mb-5" />
      <div className="rounded-card border border-border bg-surface/90 p-5 shadow-[var(--shadow-float)] backdrop-blur-sm">
        <h1 className="text-lg font-semibold">{title}</h1>
        {description && <p className="mt-1 mb-4 text-[13px] text-fg-muted">{description}</p>}
        {!description && <div className="mb-4" />}
        {children}
      </div>
      {footer && <div className="mt-4 text-center text-[13px] text-fg-muted">{footer}</div>}
    </div>
  );
}
