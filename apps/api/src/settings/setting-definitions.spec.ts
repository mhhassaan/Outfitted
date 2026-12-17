import { SETTING_DEFINITIONS, findDefinition, validateSettingValue } from './setting-definitions';

describe('setting registry (SRS 4.3 Setting keys)', () => {
  it('has unique keys, valid types and a group within 40 characters', () => {
    const keys = SETTING_DEFINITIONS.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const d of SETTING_DEFINITIONS) {
      expect(['number', 'money', 'boolean', 'string', 'userId', 'json']).toContain(d.valueType);
      expect(d.key.length).toBeLessThanOrEqual(80);
      expect(d.group.length).toBeLessThanOrEqual(40);
      expect(d.description.length).toBeLessThanOrEqual(250);
    }
  });

  it('every default validates against its own schema (approver keys have no default)', () => {
    for (const d of SETTING_DEFINITIONS) {
      if (d.default === null) {
        expect(d.valueType).toBe('userId');
        continue;
      }
      expect(validateSettingValue(d, d.default)).toMatchObject({ ok: true });
    }
  });

  it('carries the defaults the SRS names', () => {
    const v = (k: string) => findDefinition(k)!.default;
    expect(v('asset.threshold')).toBe(10000);
    expect(v('urgent.maxValue')).toBe(50000);
    expect(v('loan.overdueLadder')).toEqual([1, 3, 7, 14]);
    expect(v('retention.auditYears')).toBe(7);
    expect(v('security.twoPersonAdminChange')).toBe(true);
    expect(v('calendar.weekend')).toEqual(['SAT', 'SUN']);
    expect(v('company.currency')).toBe('PKR');
    expect(v('company.timeZone')).toBe('Asia/Karachi');
  });

  it('marks the public keys', () => {
    expect(
      SETTING_DEFINITIONS.filter((d) => d.public)
        .map((d) => d.key)
        .sort(),
    ).toEqual(['asset.threshold', 'calendar.holidays', 'calendar.weekend', 'company.currency', 'company.timeZone', 'loan.periodWorkingDays']);
  });

  it('rejects the wrong type (FR-MDS-012)', () => {
    const d = (k: string) => findDefinition(k)!;
    expect(validateSettingValue(d('approval.reminderDays'), '2')).toMatchObject({ ok: false });
    expect(validateSettingValue(d('approval.reminderDays'), 1.5)).toMatchObject({ ok: false });
    expect(validateSettingValue(d('asset.threshold'), -1)).toMatchObject({ ok: false });
    expect(validateSettingValue(d('asset.threshold'), 10.005)).toMatchObject({ ok: false });
    expect(validateSettingValue(d('asset.threshold'), 10.5)).toMatchObject({ ok: true });
    expect(validateSettingValue(d('security.twoPersonAdminChange'), 'yes')).toMatchObject({ ok: false });
    expect(validateSettingValue(d('approver.cto'), 'not-a-uuid')).toMatchObject({ ok: false });
    expect(validateSettingValue(d('approver.cto'), '11111111-1111-4111-8111-111111111111')).toMatchObject({ ok: true });
    expect(validateSettingValue(d('calendar.holidays'), ['2026-13-xx'])).toMatchObject({ ok: false });
    expect(validateSettingValue(d('calendar.holidays'), ['2026-12-25'])).toMatchObject({ ok: true });
    expect(validateSettingValue(d('loan.overdueLadder'), [1, 2, 3])).toMatchObject({ ok: false });
    expect(validateSettingValue(d('audit.reasonMinLength'), 5)).toMatchObject({ ok: false });
  });
});
