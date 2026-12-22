import type { MenuEntry } from '@/lib/api/types';

/** Sections of the sidebar and the command menu. The API sends a flat menu; the web app groups it by key. */
export interface NavGroupDef {
  id: string;
  label: string;
  keys: readonly string[];
}

/** Dashboard stays on top, outside any section. */
export const TOP_KEYS: readonly string[] = ['dashboard'];

export const NAV_GROUPS: readonly NavGroupDef[] = [
  { id: 'work', label: 'My work', keys: ['waiting', 'my-items', 'my-requests', 'approvals', 'notifications'] },
  { id: 'inventory', label: 'Inventory', keys: ['assets', 'stock', 'licenses', 'loans', 'scan'] },
  { id: 'operations', label: 'Operations', keys: ['fulfilment', 'tickets', 'purchases', 'disposals'] },
  { id: 'people', label: 'People', keys: ['employees', 'contracts', 'clearances'] },
  { id: 'admin', label: 'Admin', keys: ['reports', 'imports', 'audit', 'settings', 'system'] },
];

export interface NavSection {
  id: string;
  label: string;
  entries: MenuEntry[];
}

/** Sections with at least one entry the user may open. Entries with an unknown key go to "More". */
export function groupMenu(menu: MenuEntry[]): { top: MenuEntry[]; sections: NavSection[] } {
  const known = new Set<string>([...TOP_KEYS, ...NAV_GROUPS.flatMap((g) => g.keys)]);
  const sections: NavSection[] = NAV_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    entries: g.keys.flatMap((k) => menu.filter((m) => m.key === k)),
  }));
  const other = menu.filter((m) => !known.has(m.key));
  if (other.length) sections.push({ id: 'more', label: 'More', entries: other });
  return { top: menu.filter((m) => TOP_KEYS.includes(m.key)), sections: sections.filter((s) => s.entries.length) };
}
