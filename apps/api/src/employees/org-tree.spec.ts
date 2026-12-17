import { buildOrgTree, findCycles } from './org-tree';

const u = (id: string, managerId: string | null, status: 'ACTIVE' | 'NOTICE' | 'INACTIVE' = 'ACTIVE', departmentId: string | null = 'd1') => ({
  id,
  name: `User ${id}`,
  employeeCode: `C-${id}`,
  status,
  departmentId,
  managerId,
});

describe('org tree', () => {
  it('finds each cycle once and none in a clean tree', () => {
    expect(findCycles([u('a', null), u('b', 'a'), u('c', 'b')])).toEqual([]);
    const cycles = findCycles([u('a', 'c'), u('b', 'a'), u('c', 'b'), u('d', 'a')]);
    expect(cycles).toHaveLength(1);
    expect([...cycles[0]].sort()).toEqual(['a', 'b', 'c']);
  });

  it('lists users without a manager and users whose manager is inactive, and leaves inactive users out of the nodes', () => {
    const t = buildOrgTree([u('ceo', null), u('a', 'ceo'), u('gone', 'ceo', 'INACTIVE'), u('b', 'gone')]);
    expect(t.nodes.map((n) => n.userId).sort()).toEqual(['a', 'b', 'ceo']);
    expect(t.orphans).toEqual(expect.arrayContaining([expect.objectContaining({ userId: 'ceo', reason: 'NO_MANAGER' }), expect.objectContaining({ userId: 'b', reason: 'MANAGER_INACTIVE' })]));
  });

  it('keeps the manager chain above a department match', () => {
    const t = buildOrgTree([u('ceo', null, 'ACTIVE', 'mgmt'), u('lead', 'ceo', 'ACTIVE', 'eng'), u('dev', 'lead', 'ACTIVE', 'eng'), u('sales', 'ceo', 'ACTIVE', 'sal')], { departmentId: 'eng' });
    expect(t.nodes.map((n) => n.userId).sort()).toEqual(['ceo', 'dev', 'lead']);
  });
});
