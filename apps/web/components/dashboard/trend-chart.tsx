'use client';

import type { TrendSeries } from '@outfitted/shared';
import { Card, CardHeader, CardTitle, LinkButton } from '@/components/ui';
import { formatMoneyCompact } from '@/lib/format';
import { cn } from '@/lib/utils';

const COLORS = ['bg-accent', 'bg-border-strong', 'bg-warning-solid'];
const CHART_H = 148;

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Top of the y-axis: a multiple of 3, so the three grid steps carry whole numbers. */
function niceMax(value: number): number {
  return Math.max(3, Math.ceil(value / 3) * 3);
}

function short(value: number, unit: TrendSeries['unit']) {
  return unit === 'pkr' ? formatMoneyCompact(value).replace('PKR ', '') : value.toLocaleString('en-US');
}

/**
 * Weekly bars for the last 8 weeks. Fixed height, fixed number of columns: the card never changes size with the data.
 * The same numbers are in a hidden table for screen readers, so the chart does not hide data behind colour or shape.
 */
export function TrendChart({ series, className }: { series: TrendSeries; className?: string }) {
  const max = niceMax(Math.max(0, ...series.points.flatMap((p) => Object.values(p.values))));
  const total = (key: string) => series.points.reduce((sum, p) => sum + (p.values[key] ?? 0), 0);
  return (
    <Card className={cn('flex min-w-0 flex-col overflow-hidden', className)} data-widget={`trend-${series.id}`}>
      <CardHeader className="h-14 shrink-0">
        <CardTitle className="truncate">{series.title}</CardTitle>
        <ul className="flex shrink-0 items-center gap-4 text-xs text-fg-muted">
          {series.keys.map((k, i) => (
            <li key={k.key} className="flex items-center gap-1.5 whitespace-nowrap">
              <span className={cn('size-2 rounded-[2px]', COLORS[i])} aria-hidden />
              {k.label}
              <span className="font-medium text-fg tnum">{short(total(k.key), series.unit)}</span>
            </li>
          ))}
        </ul>
      </CardHeader>
      <div className="px-4 pb-3 pt-4" aria-hidden>
        <div className="relative flex" style={{ height: CHART_H }}>
          <div className="flex w-9 shrink-0 flex-col justify-between pr-2 text-right text-[11px] text-fg-subtle tnum">
            {[max, (max * 2) / 3, max / 3, 0].map((v) => (
              <span key={v} className="-my-1.5 leading-3">
                {short(Math.round(v), series.unit)}
              </span>
            ))}
          </div>
          <div className="relative flex flex-1 items-end gap-2">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="pointer-events-none absolute inset-x-0 border-t border-border" style={{ top: `${(i / 3) * 100}%` }} />
            ))}
            {series.points.map((p) => (
              <div key={p.week} className="relative flex h-full min-w-0 flex-1 items-end justify-center gap-0.5">
                {series.keys.map((k, i) => {
                  const v = p.values[k.key] ?? 0;
                  return (
                    <span
                      key={k.key}
                      title={`${k.label}, week of ${dayMonth.format(new Date(p.week))}: ${short(v, series.unit)}`}
                      className={cn('w-full max-w-5 rounded-t-[3px]', COLORS[i])}
                      style={{ height: `${(v / max) * 100}%`, minHeight: v > 0 ? 2 : 0 }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-2 flex pl-9 gap-2 text-[11px] text-fg-muted tnum">
          {series.points.map((p) => (
            <span key={p.week} className="min-w-0 flex-1 truncate text-center">
              {dayMonth.format(new Date(p.week))}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-auto flex h-10 shrink-0 items-center justify-between border-t border-border bg-surface-2 px-4 text-xs text-fg-muted">
        <span className="truncate">Last 8 weeks. Each bar is one week, starting on Monday.</span>
        {series.href && (
          <LinkButton href={series.href} size="sm">
            Open details
          </LinkButton>
        )}
      </div>
      <table className="sr-only">
        <caption>{series.title}</caption>
        <thead>
          <tr>
            <th>Week of</th>
            {series.keys.map((k) => (
              <th key={k.key}>{k.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {series.points.map((p) => (
            <tr key={p.week}>
              <td>{dayMonth.format(new Date(p.week))}</td>
              {series.keys.map((k) => (
                <td key={k.key}>{p.values[k.key] ?? 0}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
