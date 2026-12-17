import { ENTITY_PERMISSIONS, ImportRegistry, RowErrors, mayImport, normPath, parseBool, pathSegments, validIsoDate } from './import.types';

describe('import helpers', () => {
  it('normalises typed and stored location paths to one key', () => {
    expect(normPath(' HQ /  Floor 2 / Room 204 ')).toBe('hq/floor 2/room 204');
    expect(normPath('/HQ/Floor 2/Room 204')).toBe('hq/floor 2/room 204');
    expect(pathSegments('HQ / Floor  2')).toEqual(['HQ', 'Floor 2']);
  });

  it('parses booleans and dates strictly', () => {
    expect(parseBool('Yes')).toBe(true);
    expect(parseBool('')).toBe(false);
    expect(parseBool('maybe')).toBeUndefined();
    expect(validIsoDate('2026-02-29')).toBe(false);
    expect(validIsoDate('2028-02-29')).toBe(true);
  });

  it('maps each entity to its permission codes (5.2.2)', () => {
    const p = (...codes: string[]) => ({ userId: 'u', name: 'n', sessionId: null, permissions: new Set(codes) });
    expect(mayImport(p('employees.manage'), 'users')).toBe(true);
    expect(mayImport(p('vendors.manage'), 'users')).toBe(false);
    expect(ENTITY_PERMISSIONS.locations).toEqual(['settings.manage']);
    expect(ENTITY_PERMISSIONS['opening-stock']).toEqual(['stock.issue']);
  });

  it('keeps one importer per entity in the registry and counts error rows once', () => {
    const reg = new ImportRegistry();
    const imp = { entity: 'assets', columns: [], validate: jest.fn(), apply: jest.fn() } as never;
    reg.register(imp);
    expect(reg.get('assets')).toBe(imp);
    expect(reg.get('licenses')).toBeUndefined();
    const e = new RowErrors();
    e.add(2, 'a', 'X', 'm');
    e.add(2, 'b', 'X', 'm');
    e.add(5, 'a', 'X', 'm');
    expect(e.rows()).toBe(2);
  });
});
