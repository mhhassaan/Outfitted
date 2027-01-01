import { Card, Skeleton } from '@/components/ui';

/** Shown at once while the next page loads: a title and a table frame, the shape most pages have. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-7xl" aria-busy="true" aria-label="Loading page">
      <div className="mb-5 flex h-14 items-end justify-between gap-3">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-9 w-28" />
      </div>
      <div className="mb-4 flex gap-2">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-9 w-24" />
        <Skeleton className="h-9 w-24" />
      </div>
      <Card className="overflow-hidden">
        <div className="h-11 border-b border-border bg-surface-2" />
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex h-12 items-center gap-4 border-b border-border px-4 last:border-b-0">
            <Skeleton className="h-4 w-1/4" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-1/6" />
          </div>
        ))}
      </Card>
    </div>
  );
}
