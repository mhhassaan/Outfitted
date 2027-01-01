import { Injectable } from '@nestjs/common';
import { mapLimit } from '../common/map-limit';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { SettingsService } from '../settings/settings.service';
import { AcknowledgementsWaitingSource } from './sources/acknowledgements.source';
import { ApprovalsWaitingSource } from './sources/approvals.source';
import { ClearancesWaitingSource } from './sources/clearances.source';
import { ContractsWaitingSource } from './sources/contracts.source';
import { FulfilmentsWaitingSource } from './sources/fulfilments.source';
import { LossReviewsWaitingSource } from './sources/loss-reviews.source';
import { ReclaimNoticesWaitingSource } from './sources/reclaim.source';
import { ReservationOffersWaitingSource } from './sources/reservations.source';
import { VendorReturnsWaitingSource } from './sources/vendor-returns.source';
import { byAge } from './waiting-rules';
import { WAITING_KEYS, WaitingContext, WaitingKey, WaitingBanner, WaitingResponse, WaitingSource, WaitingItem } from './waiting.types';

/** GET /me/waiting: what needs the caller's action, computed live from the records (FR-NTF-021, UI-022). Read only. */
@Injectable()
export class WaitingService {
  private readonly sources: WaitingSource[];

  constructor(
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly approvals: ApprovalsWaitingSource,
    fulfilments: FulfilmentsWaitingSource,
    acknowledgements: AcknowledgementsWaitingSource,
    clearances: ClearancesWaitingSource,
    reservations: ReservationOffersWaitingSource,
    reclaim: ReclaimNoticesWaitingSource,
    vendorReturns: VendorReturnsWaitingSource,
    contracts: ContractsWaitingSource,
    lossReviews: LossReviewsWaitingSource,
  ) {
    this.sources = [this.approvals, fulfilments, acknowledgements, clearances, reservations, reclaim, vendorReturns, contracts, lossReviews];
  }

  async forCaller(principal: Principal, context?: Omit<WaitingContext, 'principal'>): Promise<WaitingResponse> {
    const ctx = { ...(context ?? (await this.context())), principal };
    const out = Object.fromEntries(WAITING_KEYS.map((k) => [k, [] as WaitingItem[]])) as Record<WaitingKey, WaitingItem[]>;
    // A few sources at a time: one after the other costs a network round trip for every read on a far database,
    // and all nine at once could use the whole connection pool.
    const found = await mapLimit(this.sources, 3, async (source) => [source.key, (await source.collect(ctx)).sort(byAge)] as const);
    for (const [key, items] of found) out[key] = items;
    const counts = Object.fromEntries(WAITING_KEYS.map((k) => [k, out[k].length])) as Record<WaitingKey, number>;
    const all = WAITING_KEYS.flatMap((k) => out[k]);
    const showBanner = (await this.settings.get<boolean>('ntf.showBanner')) !== false;
    return {
      ...out,
      counts,
      total: all.length,
      overdueCount: all.filter((i) => i.overdue).length,
      escalationDays: ctx.escalationDays,
      overdueApprovals: out.approvals.filter((i) => i.overdue).length,
      showBanner,
    };
  }

  /**
   * What the page banner needs (FR-NTF-022): only the approval source, not all nine. The banner sits on every page, so
   * it must stay cheap on a database that is far away.
   */
  async bannerForCaller(principal: Principal): Promise<WaitingBanner> {
    const ctx = { ...(await this.context()), principal };
    const [items, flag, reminderDays] = await Promise.all([this.approvals.collect(ctx), this.settings.get<boolean>('ntf.showBanner'), this.settings.get<number>('approval.reminderDays')]);
    // FR-NTF-022: the banner starts at the reminder threshold, not the escalation threshold. Steps that already
    // escalated are counted apart, because they no longer "escalate soon".
    return {
      showBanner: flag !== false,
      escalationDays: ctx.escalationDays,
      reminderDays,
      overdueApprovals: items.filter((i) => !i.escalated && (i.ageDays ?? 0) >= reminderDays).length,
      escalatedApprovals: items.filter((i) => i.escalated).length,
    };
  }

  private async context(): Promise<Omit<WaitingContext, 'principal'>> {
    const now = this.clock.now();
    const [weekend, holidays, escalationDays] = await Promise.all([
      this.settings.get<string[]>('calendar.weekend'),
      this.settings.get<string[]>('calendar.holidays'),
      this.settings.get<number>('approval.escalationDays'),
    ]);
    return { now, calendar: { weekend, holidays }, escalationDays };
  }
}
