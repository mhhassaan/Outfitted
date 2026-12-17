export interface TreeUser {
  id: string;
  name: string;
  employeeCode: string;
  status: 'ACTIVE' | 'NOTICE' | 'INACTIVE';
  departmentId: string | null;
  managerId: string | null;
}

export interface OrgTreeResult {
  nodes: { userId: string; name: string; employeeCode: string; managerId: string | null; status: string; departmentId: string | null }[];
  cycles: string[][];
  orphans: { userId: string; name: string; reason: 'NO_MANAGER' | 'MANAGER_INACTIVE' | 'MANAGER_MISSING' }[];
}

/** Finds the reporting-line cycles of a user list (each cycle once, in walking order). */
export function findCycles(users: Pick<TreeUser, 'id' | 'managerId'>[]): string[][] {
  const mgr = new Map(users.map((u) => [u.id, u.managerId]));
  const done = new Set<string>();
  const cycles: string[][] = [];
  for (const u of users) {
    if (done.has(u.id)) continue;
    const path: string[] = [];
    const onPath = new Map<string, number>();
    let cur: string | null | undefined = u.id;
    while (cur && !done.has(cur)) {
      if (onPath.has(cur)) {
        cycles.push(path.slice(onPath.get(cur)));
        break;
      }
      onPath.set(cur, path.length);
      path.push(cur);
      cur = mgr.get(cur) ?? null;
    }
    for (const p of path) done.add(p);
  }
  return cycles;
}

/**
 * Org tree data (FR-AUTH-036): the non-inactive users as nodes (optionally limited to a department or a search,
 * keeping the chain of managers above each match), the cycles found, and the users that need attention.
 */
export function buildOrgTree(all: TreeUser[], filter: { departmentId?: string; q?: string } = {}): OrgTreeResult {
  const byId = new Map(all.map((u) => [u.id, u]));
  const live = all.filter((u) => u.status !== 'INACTIVE');
  const q = filter.q?.trim().toLowerCase();
  const matches = (u: TreeUser) => (!filter.departmentId || u.departmentId === filter.departmentId) && (!q || u.name.toLowerCase().includes(q) || u.employeeCode.toLowerCase().includes(q));
  const keep = new Set<string>();
  for (const u of live) {
    if (!matches(u)) continue;
    let cur: TreeUser | undefined = u;
    for (let i = 0; cur && !keep.has(cur.id) && cur.status !== 'INACTIVE' && i < 1000; i++) {
      keep.add(cur.id);
      cur = cur.managerId ? byId.get(cur.managerId) : undefined;
    }
  }
  const orphans: OrgTreeResult['orphans'] = [];
  for (const u of live) {
    if (!keep.has(u.id)) continue;
    if (!u.managerId) orphans.push({ userId: u.id, name: u.name, reason: 'NO_MANAGER' });
    else {
      const m = byId.get(u.managerId);
      if (!m) orphans.push({ userId: u.id, name: u.name, reason: 'MANAGER_MISSING' });
      else if (m.status === 'INACTIVE') orphans.push({ userId: u.id, name: u.name, reason: 'MANAGER_INACTIVE' });
    }
  }
  return {
    nodes: live.filter((u) => keep.has(u.id)).map((u) => ({ userId: u.id, name: u.name, employeeCode: u.employeeCode, managerId: u.managerId, status: u.status, departmentId: u.departmentId })),
    cycles: findCycles(live),
    orphans,
  };
}
