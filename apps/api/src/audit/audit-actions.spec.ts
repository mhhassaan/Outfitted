import { AUDIT_ACTIONS, AuditAction, deniedOf, isCatalogueAction, reasonRequired, reasonRule } from './audit-actions';
import { Audited } from './audited.decorator';

describe('audit catalogue (SRS 3.14.1)', () => {
  it('has unique, dotted, lower-case names of at most 60 characters', () => {
    for (const a of AUDIT_ACTIONS) {
      expect(a).toMatch(/^[a-z_]+(\.[a-z_]+)+$/);
      expect(a.length).toBeLessThanOrEqual(60);
    }
    expect(AUDIT_ACTIONS.size).toBeGreaterThan(150);
  });

  it('exposes upper-case constants', () => {
    expect(AuditAction.AUTH_LOGIN_SUCCESS).toBe('auth.login.success');
    expect(AuditAction.SETTING_UPDATE).toBe('setting.update');
    expect(AuditAction.STOCK_ISSUE_DENIED).toBe('stock.issue.denied');
    expect(AuditAction.AUDIT_VIEW).toBe('audit.view');
  });

  it('knows which actions need a reason', () => {
    expect(reasonRequired('setting.update')).toBe(true);
    expect(reasonRequired('approval.reject')).toBe(true);
    expect(reasonRequired('asset.create')).toBe(false);
    expect(reasonRule('license.renew')).toBe('C');
    expect(reasonRequired('license.renew')).toBe(false);
    expect(reasonRule('nope.nope')).toBeUndefined();
  });

  it('accepts <action>.denied for any catalogue action but not unknown names', () => {
    expect(isCatalogueAction('stock.issue')).toBe(true);
    expect(isCatalogueAction('request.submit.denied')).toBe(true);
    expect(isCatalogueAction('access.denied')).toBe(true);
    expect(isCatalogueAction('made.up')).toBe(false);
    expect(isCatalogueAction('made.up.denied')).toBe(false);
    expect(deniedOf('stock.issue')).toBe('stock.issue.denied');
    expect(deniedOf('stock.issue.denied')).toBe('stock.issue.denied');
  });

  it('@Audited rejects a name outside the catalogue at decoration time', () => {
    expect(() => Audited('made.up' as never)).toThrow(/catalogue/);
    expect(() => Audited(AuditAction.ASSET_CREATE)).not.toThrow();
  });
});
