import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Showcase } from './showcase';

export const metadata = { title: 'Design system' };

/** Component gallery for developers. Not part of the product: 404 in production. */
export default function DesignPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <Suspense>
      <div className="mx-auto max-w-[1400px] p-4 sm:p-6">
        <h1 className="mb-1 text-xl font-semibold">Design system</h1>
        <p className="mb-6 max-w-[65ch] text-[13px] text-fg-muted">
          Every shared component, in light and dark. Source: apps/web/components/ui. Rules: docs/ui-direction.md and docs/web-conventions.md.
        </p>
        <div className="grid gap-6 xl:grid-cols-2">
          <div className="light rounded-card border border-border bg-bg p-4 text-fg">
            <h2 className="mb-4 text-xs font-semibold tracking-wide text-fg-subtle uppercase">Light</h2>
            <Showcase interactive />
          </div>
          <div className="dark rounded-card border border-border bg-bg p-4 text-fg">
            <h2 className="mb-4 text-xs font-semibold tracking-wide text-fg-subtle uppercase">Dark</h2>
            <Showcase />
          </div>
        </div>
      </div>
    </Suspense>
  );
}
