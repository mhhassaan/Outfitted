import { Prisma } from '@prisma/client';
import { requireScope, scopeFor, scopeSql, scopeWhere, widestScope } from './scope';

const principal = (entries: [string, 'OWN' | 'TEAM' | 'ALL'][]) => ({ permissions: new Set(entries.map(([c]) => c)), scopes: new Map(entries) });

describe('widestScope (FR-AUTH-021)', () => {
  it('takes the widest of several scopes', () => {
    expect(widestScope(['OWN', 'TEAM'])).toBe('TEAM');
    expect(widestScope(['TEAM', 'ALL', 'OWN'])).toBe('ALL');
    expect(widestScope(['OWN'])).toBe('OWN');
    expect(widestScope([])).toBeNull();
  });
});

describe('scopeFor (FR-AUTH-013)', () => {
  it('returns the scope of a held permission and null otherwise', () => {
    const p = principal([['assets.read', 'TEAM']]);
    expect(scopeFor(p, 'assets.read')).toBe('TEAM');
    expect(scopeFor(p, 'assets.write')).toBeNull();
  });
  it('fails closed to OWN when the principal carries no scope map', () => {
    expect(scopeFor({ permissions: new Set(['assets.read']) }, 'assets.read')).toBe('OWN');
  });
  it('requireScope throws 403 FORBIDDEN without the permission', () => {
    expect(() => requireScope(principal([]), 'assets.read')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(requireScope(principal([['assets.read', 'ALL']]), 'assets.read')).toBe('ALL');
  });
});

describe('scopeWhere (Prisma filter)', () => {
  it('ALL adds no condition', () => expect(scopeWhere('ALL', 'u1', { ownerIdField: 'userId' })).toEqual({}));
  it('OWN filters the owner column', () => expect(scopeWhere('OWN', 'u1', { ownerIdField: 'holderId' })).toEqual({ holderId: 'u1' }));
  it('TEAM covers the caller and users whose managerId is the caller', () => {
    expect(scopeWhere('TEAM', 'u1', { ownerIdField: 'userId', ownerRelation: 'user' })).toEqual({ OR: [{ userId: 'u1' }, { user: { managerId: 'u1' } }] });
    expect(scopeWhere('TEAM', 'u1', { ownerIdField: 'id' })).toEqual({ OR: [{ id: 'u1' }, { managerId: 'u1' }] });
  });
  it('TEAM on another table needs the relation', () => {
    expect(() => scopeWhere('TEAM', 'u1', { ownerIdField: 'userId' })).toThrow();
  });
});

describe('scopeSql (raw filter)', () => {
  const col = Prisma.raw('a.holder_id');
  it('builds bound-parameter fragments', () => {
    expect(scopeSql('ALL', 'u1', col).sql).toBe('TRUE');
    const own = scopeSql('OWN', 'u1', col);
    expect(own.sql).toContain('a.holder_id = ?::uuid');
    expect(own.values).toEqual(['u1']);
    const team = scopeSql('TEAM', 'u1', col);
    expect(team.sql).toContain('manager_id');
    expect(team.values).toEqual(['u1', 'u1']);
  });
});
