'use client';

import { Bookmark, Trash2 } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Button, Input, Popover } from '@/components/ui';
import { useSession } from '@/lib/session';
import type { UrlPatch } from '@/lib/hooks/use-url-state';
import type { ListState } from './data-table';

interface View {
  name: string;
  query: string;
}

function read(key: string): View[] {
  const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (!Array.isArray(raw)) return [];
  return raw.filter((v) => typeof v?.name === 'string' && typeof v.query === 'string');
}

export function ListViews({ list }: { list: ListState }) {
  const { me } = useSession();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [views, setViews] = useState<View[]>([]);
  const [error, setError] = useState('');
  if (!me) return null;
  const key = 'outfitted:list:' + me.user.id + ':' + path;
  function change(next: boolean) {
    setOpen(next);
    setName('');
    setError('');
    setViews([]);
    if (next)
      try {
        setViews(read(key));
      } catch {
        setError('Could not read saved views in this browser.');
      }
  }
  function save(next: View[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setViews(next);
      setError('');
      setName('');
    } catch {
      setError('Could not save changes. Check browser storage.');
    }
  }
  function apply(view: View) {
    const patch: UrlPatch = { page: null, sort: null, q: null };
    for (const field of Object.keys(list.params.filters)) patch['filter[' + field + ']'] = null;
    for (const [field, value] of new URLSearchParams(view.query)) {
      if (/^(q|sort|filter\[[A-Za-z0-9_.]+\])$/.test(field)) patch[field] = value;
    }
    list.set(patch);
    change(false);
  }
  const label = name.trim();
  const duplicate = views.some((v) => v.name === label);
  return (
    <Popover open={open} onOpenChange={change} align="end" className="w-72 max-w-[90vw]" trigger={<Button leftIcon={<Bookmark size={15} />}>Views</Button>}>
      <div className="space-y-3">
        <div>
          <h3 className="font-medium">Saved views</h3>
          <p className="text-xs text-fg-muted">Save search, filters and sorting in this browser.</p>
        </div>
        {views.length > 0 && (
          <ul className="max-h-56 overflow-auto">
            {views.map((v) => (
              <li key={v.name} className="flex items-center gap-1">
                <Button variant="ghost" className="min-w-0 flex-1 justify-start" onClick={() => apply(v)}>
                  <span className="truncate">{v.name}</span>
                </Button>
                <Button variant="danger-ghost" aria-label={'Delete ' + v.name} onClick={() => save(views.filter((item) => item !== v))}>
                  <Trash2 size={14} />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!label) return;
            const { q, sort, filters } = list.params;
            const params = new URLSearchParams();
            if (q) params.set('q', q);
            if (sort) params.set('sort', sort.field + ':' + sort.direction);
            for (const [field, values] of Object.entries(filters)) params.set('filter[' + field + ']', values.join(','));
            save([...views.filter((v) => v.name !== label), { name: label, query: params.toString() }]);
          }}
        >
          <Input aria-label="View name" maxLength={60} placeholder="View name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="primary" type="submit" disabled={!label}>
            {duplicate ? 'Replace' : 'Save'}
          </Button>
        </form>
        {error && (
          <p role="alert" className="text-xs text-danger-fg">
            {error}
          </p>
        )}
      </div>
    </Popover>
  );
}
