import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import type { SettingsService } from '../settings/settings.service';
import { ClearancesWaitingSource } from './sources/clearances.source';
import { LossReviewsWaitingSource } from './sources/loss-reviews.source';
import { WaitingService } from './waiting.service';
import { WAITING_KEYS, WaitingContext, WaitingItem, WaitingKey, WaitingSource } from './waiting.types';

const principal = (over: Partial<Principal> = {}): Principal => ({ userId: 'me', name: 'Me', sessionId: null, permissions: new Set(), ...over });
const item = (kind: WaitingKey, id: string, since: string | null, overdue = false): WaitingItem => ({
  id,
  kind,
  label: id,
  detail: null,
  href: null,
  since,
  ageDays: since ? 1 : null,
  overdue,
  escalated: false,
});
const fake = (key: WaitingKey, items: WaitingItem[]): WaitingSource => ({ key, collect: async () => items });

const settings = {
  get: async (key: string) => ({ 'calendar.weekend': ['SAT', 'SUN'], 'calendar.holidays': [], 'approval.escalationDays': 4, 'clearance.signoffRoles': ['IT_ASSET_MANAGER', 'ADMIN_STORE'] })[key],
} as unknown as SettingsService;

describe('WaitingService', () => {
  const clock = new ClockService();

  it('returns every source under its key, sorted oldest first, with counts, total and overdue count', async () => {
    const sources = Object.fromEntries(WAITING_KEYS.map((k) => [k, fake(k, [])])) as Record<WaitingKey, WaitingSource>;
    sources.approvals = fake('approvals', [item('approvals', 'b', '2026-01-05T00:00:00Z'), item('approvals', 'a', '2026-01-02T00:00:00Z', true)]);
    sources.contractsEnding = fake('contractsEnding', [item('contractsEnding', 'c', null, true)]);
    const svc = new WaitingService(
      clock,
      settings,
      sources.approvals as never,
      sources.fulfilments as never,
      sources.acknowledgements as never,
      sources.clearances as never,
      sources.reservationOffers as never,
      sources.reclaimNotices as never,
      sources.vendorReturns as never,
      sources.contractsEnding as never,
      sources.lossReviews as never,
    );
    const r = await svc.forCaller(principal());
    expect(r.approvals.map((i) => i.id)).toEqual(['a', 'b']);
    expect(r.counts).toMatchObject({ approvals: 2, contractsEnding: 1, fulfilments: 0 });
    expect(r).toMatchObject({ total: 3, overdueCount: 2, escalationDays: 4 });
    for (const k of WAITING_KEYS) expect(Array.isArray(r[k])).toBe(true);
  });
});

describe('ClearancesWaitingSource', () => {
  const ctx = (p: Principal): WaitingContext => ({ principal: p, now: new Date('2026-01-07T08:00:00Z'), calendar: { weekend: ['SAT', 'SUN'], holidays: [] }, escalationDays: 4 });
  const event = (over: Record<string, unknown> = {}) => ({
    id: 'e1',
    createdAt: new Date('2026-01-01T08:00:00Z'),
    effectiveDate: new Date('2026-01-20T00:00:00Z'),
    itSignedAt: null,
    itSignedById: null,
    adminSignedAt: null,
    adminSignedById: null,
    user: { name: 'Lena Leaver' },
    ...over,
  });
  const source = (events: unknown[]) => new ClearancesWaitingSource({ client: { employeeEvent: { findMany: async () => events } } } as never, settings);
  const signer = (roles: string[]) => principal({ permissions: new Set(['clearance.signoff']), roleCodes: roles });

  it('needs clearance.signoff and one of the sign-off roles', async () => {
    expect(await source([event()]).collect(ctx(principal({ roleCodes: ['IT_ASSET_MANAGER'] })))).toEqual([]);
    expect(await source([event()]).collect(ctx(signer(['HR'])))).toEqual([]);
  });

  it('IT sees the IT side, Admin the Admin side', async () => {
    const it = await source([event()]).collect(ctx(signer(['IT_ASSET_MANAGER'])));
    expect(it).toHaveLength(1);
    expect(it[0].detail).toContain('IT sign-off');
    expect(it[0].detail).not.toContain('Admin');
    const admin = await source([event()]).collect(ctx(signer(['ADMIN_STORE'])));
    expect(admin[0].detail).toContain('Admin sign-off');
  });

  it('leaves out a side already signed and the side the caller cannot sign after signing the other', async () => {
    expect(await source([event({ itSignedAt: new Date(), itSignedById: 'x' })]).collect(ctx(signer(['IT_ASSET_MANAGER'])))).toEqual([]);
    // The caller signed the Admin side: they cannot sign IT on the same event.
    expect(await source([event({ adminSignedAt: new Date(), adminSignedById: 'me' })]).collect(ctx(signer(['IT_ASSET_MANAGER'])))).toEqual([]);
  });

  it('highlights a clearance whose last working day has passed', async () => {
    const late = await source([event({ effectiveDate: new Date('2026-01-05T00:00:00Z') })]).collect(ctx(signer(['IT_ASSET_MANAGER'])));
    expect(late[0].overdue).toBe(true);
    const fine = await source([event({ createdAt: new Date('2026-01-06T08:00:00Z') })]).collect(ctx(signer(['IT_ASSET_MANAGER'])));
    expect(fine[0].overdue).toBe(false);
  });
});

describe('LossReviewsWaitingSource', () => {
  const ctx: WaitingContext = { principal: principal({ userId: 'hr1' }), now: new Date('2026-01-07T08:00:00Z'), calendar: { weekend: ['SAT', 'SUN'], holidays: [] }, escalationDays: 4 };

  it('lists the open loss-review notices of the caller and opens the employee page', async () => {
    let where: Record<string, unknown> = {};
    const notice = { id: 'n1', title: 'Loss review needed', message: 'Sam has 2 losses in 12 months. HR review needed.', link: '/employees/u9', createdAt: new Date('2026-01-01T08:00:00Z') };
    const source = new LossReviewsWaitingSource({
      client: {
        notification: {
          findMany: async (args: { where: Record<string, unknown> }) => {
            where = args.where;
            return [notice];
          },
        },
      },
    } as never);
    const items = await source.collect(ctx);
    expect(where).toEqual({ userId: 'hr1', type: 'LOSS_REVIEW_HR', readAt: null, dismissedAt: null });
    expect(items).toEqual([expect.objectContaining({ id: 'n1', kind: 'lossReviews', href: '/employees/u9', label: 'Loss review needed', overdue: true })]);
  });
});
