import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UpdateNotificationPreferencesBody } from './notification-preferences.dto';
import { CRITICAL_NOTIFICATION_TYPES, OPTIONAL_NOTIFICATION_TYPES, optedOutTypes } from './notification-preferences';

describe('notification preferences (FR-NTF-017)', () => {
  it('keeps the critical list in the migration trigger equal to the list in code', () => {
    const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261222140000_notification_opt_out/migration.sql'), 'utf8');
    const inSql = [...sql.matchAll(/'([A-Z_]+)'/g)]
      .map((m) => m[1])
      .filter((v) => v !== 'false')
      .sort();
    expect(inSql).toEqual([...CRITICAL_NOTIFICATION_TYPES].sort());
  });

  it('has no overlap between critical and optional types', () => {
    expect(OPTIONAL_NOTIFICATION_TYPES.filter((t) => CRITICAL_NOTIFICATION_TYPES.includes(t))).toEqual([]);
    expect(OPTIONAL_NOTIFICATION_TYPES).toContain('LICENSE_UNUSED');
    expect(OPTIONAL_NOTIFICATION_TYPES).toContain('DAILY_DIGEST');
  });

  it('reads only false flags of optional types', () => {
    expect(optedOutTypes({ LICENSE_UNUSED: false, LOW_STOCK: true, APPROVAL_NEEDED: false, NOPE: false })).toEqual(['LICENSE_UNUSED']);
    expect(optedOutTypes(null)).toEqual([]);
    expect(optedOutTypes([])).toEqual([]);
  });
});

describe('UpdateNotificationPreferencesBody', () => {
  const check = async (body: object) => validate(plainToInstance(UpdateNotificationPreferencesBody, body), { whitelist: true, forbidNonWhitelisted: true });

  it('takes the same items the GET answer returns', async () => {
    expect(await check({ items: [{ type: 'LICENSE_UNUSED', enabled: false }] })).toEqual([]);
  });

  it('refuses a critical type, a missing flag and the old disabled list', async () => {
    expect((await check({ items: [{ type: 'APPROVAL_NEEDED', enabled: false }] })).length).toBeGreaterThan(0);
    expect((await check({ items: [{ type: 'LICENSE_UNUSED' }] })).length).toBeGreaterThan(0);
    expect((await check({ disabled: ['LICENSE_UNUSED'] })).length).toBeGreaterThan(0);
  });
});
