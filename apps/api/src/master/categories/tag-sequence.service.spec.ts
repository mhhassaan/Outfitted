import { TAG_PREFIX_RE, TagSequenceService } from './tag-sequence.service';

describe('TagSequenceService (FR-MDS-016, FR-MDS-017)', () => {
  const svc = new TagSequenceService({} as never);

  it('formats OFT-<PREFIX>-<5 digits> and grows past 99,999', () => {
    expect(svc.format('MON', 1)).toBe('OFT-MON-00001');
    expect(svc.format('LAP', 123n)).toBe('OFT-LAP-00123');
    expect(svc.format('LAP', 123456n)).toBe('OFT-LAP-123456');
  });

  it('accepts 2 to 6 uppercase letters or digits only', () => {
    for (const ok of ['MO', 'MON', 'A1B2C3']) expect(TAG_PREFIX_RE.test(ok)).toBe(true);
    for (const bad of ['M', 'mon', 'TOOLONG1', 'AB-C', 'AB C', '']) expect(TAG_PREFIX_RE.test(bad)).toBe(false);
    expect(() => svc.assertPrefix('x')).toThrow();
  });
});
