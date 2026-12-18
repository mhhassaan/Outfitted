import type { ReactNode } from 'react';

/** Plain centred card for public and first-login screens. */
export function AuthCard({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="w-full max-w-sm">
      <div className="mb-5 flex items-center gap-2 font-semibold tracking-tight">
        <span className="flex size-7 items-center justify-center rounded-[7px] bg-accent text-sm text-accent-fg">O</span>
        Outfitted IMS
      </div>
      <div className="rounded-card border border-border bg-surface p-5">
        <h1 className="text-lg font-semibold">{title}</h1>
        {description && <p className="mt-1 mb-4 text-[13px] text-fg-muted">{description}</p>}
        {!description && <div className="mb-4" />}
        {children}
      </div>
      {footer && <div className="mt-4 text-center text-[13px] text-fg-muted">{footer}</div>}
    </div>
  );
}
