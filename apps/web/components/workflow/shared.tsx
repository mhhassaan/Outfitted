'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo } from 'react';
import type { FieldValues, Path } from 'react-hook-form';
import { ComboboxField } from '@/components/forms/form';
import { useLookup } from '@/components/assets/pickers';
import type { ComboboxOption } from '@/components/ui';
import { Badge, Skeleton } from '@/components/ui';
import { api } from '@/lib/api/client';
import { numOrNull, rec, str, text, toPage } from '@/lib/api/normalize';
import { stockApi, type StockLocation } from '@/lib/api/stock';
import { plural } from '@/lib/utils';

/** Stock locations (stores and pantries) as select options. A handful of rows, loaded once. */
export function useStockLocations(kind?: 'STORE' | 'PANTRY', enabled = true) {
  const query = useQuery({ queryKey: ['stock', 'locations', kind ?? 'all'], queryFn: () => stockApi.locations(kind ? { 'filter[kind]': kind } : {}), staleTime: 60_000, enabled });
  const options = useMemo(() => (query.data ?? []).map((l: StockLocation) => ({ value: l.id, label: l.name })), [query.data]);
  return { ...query, options };
}

export interface CatalogueItem {
  id: string;
  name: string;
  category: string | null;
  unit: string | null;
  packSize: number | null;
  defaultUnitCost: string | null;
}

export const catalogueItem = (r: Record<string, unknown>): CatalogueItem => {
  const name = [str(r.manufacturer), str(r.name)].filter(Boolean).join(' ');
  return {
    id: text(r.id),
    name: name || text(r.id),
    category: str(r.categoryName ?? rec(r.category).name),
    unit: str(r.unit),
    packSize: numOrNull(r.packSize),
    defaultUnitCost: str(r.defaultUnitCost),
  };
};

export const catalogueOption = (m: CatalogueItem): ComboboxOption => ({ value: m.id, label: m.name, description: m.category ?? undefined });

/** Requestable catalogue for the new request form (no cost fields, any requester). */
export function CatalogueField<T extends FieldValues>(p: { name: Path<T>; label: string; required?: boolean; hint?: React.ReactNode; selected?: ComboboxOption }) {
  const l = useLookup('catalogue', async (q) => toPage(await api.get<unknown>('/item-models/catalogue', { q, page: 1, pageSize: 25 }), catalogueItem), catalogueOption);
  return <ComboboxField {...p} {...l} placeholder="Search the catalogue" />;
}

/** Consumable item models for the stock forms. */
export function ConsumableField<T extends FieldValues>(p: { name: Path<T>; label: string; required?: boolean; hint?: React.ReactNode; selected?: ComboboxOption }) {
  const l = useLookup(
    'consumables',
    async (q) => toPage(await api.get<unknown>('/item-models', { q, page: 1, pageSize: 25, 'filter[kind]': 'CONSUMABLE', 'filter[archived]': 'false' }), catalogueItem),
    catalogueOption,
  );
  return <ComboboxField {...p} {...l} placeholder="Search consumables" />;
}

export function ageInDays(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 86_400_000)) : null;
}

export function AgeText({ iso }: { iso: string | null | undefined }) {
  const d = ageInDays(iso);
  if (d === null) return <span className="text-fg-subtle">-</span>;
  return <span className="tnum">{d === 0 ? 'Today' : plural(d, 'day')}</span>;
}

export const requestRef = (n: number) => `REQ-${String(n).padStart(6, '0')}`;

export function RequestLink({ id, number }: { id: string; number: number }) {
  return (
    <Link href={`/requests/${id}`} className="hit-slop font-mono text-[12.5px] text-accent hover:underline">
      {requestRef(number)}
    </Link>
  );
}

export function UrgentBadge() {
  return <Badge tone="danger">Urgent</Badge>;
}

export function ScreenSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  );
}
