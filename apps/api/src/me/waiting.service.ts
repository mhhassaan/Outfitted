import { Injectable } from '@nestjs/common';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { SettingsService } from '../settings/settings.service';
import { AcknowledgementsWaitingSource } from './sources/acknowledgements.source';
import { ApprovalsWaitingSource } from './sources/approvals.source';
import { ClearancesWaitingSource } from './sources/clearances.source';
import { ContractsWaitingSource } from './sources/contracts.source';
import { FulfilmentsWaitingSource } from './sources/fulfilments.source';
import { ReclaimNoticesWaitingSource } from './sources/reclaim.source';
import { ReservationOffersWaitingSource } from './sources/reservations.source';
import { VendorReturnsWaitingSource } from './sources/vendor-returns.source';
import { byAge } from './waiting-rules';
import { WAITING_KEYS, WaitingContext, WaitingKey, WaitingResponse, WaitingSource, WaitingItem } from './waiting.types';

/** GET /me/waiting: what needs the caller's action, computed live from the records (FR-NTF-021, UI-022). Read only. */
@Injectable()
export class WaitingService {
  private readonly sources: WaitingSource[];

  constructor(
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    approvals: ApprovalsWaitingSource,
    fulfilments: FulfilmentsWaitingSource,
    acknowledgements: AcknowledgementsWaitingSource,
    clearances: ClearancesWaitingSource,
    reservations: ReservationOffersWaitingSource,
    reclaim: ReclaimNoticesWaitingSource,
    vendorReturns: VendorReturnsWaitingSource,
    contracts: ContractsWaitingSource,
  ) {
    this.sources = [approvals, fulfilments, acknowledgements, clearances, reservations, reclaim, vendorReturns, contracts];
  }

  async forCaller(principal: Principal, context?: Omit<WaitingContext, 'principal'>): Promise<WaitingResponse> {
    const ctx = { ...(context ?? (await this.context())), principal };
    const out = Object.fromEntries(WAITING_KEYS.map((k) => [k, [] as WaitingItem[]])) as Record<WaitingKey, WaitingItem[]>;
    // Sources run one after the other: each is a few short reads and the pool is small on the hosted database.
    for (const source of this.sources) out[source.key] = (await source.collect(ctx)).sort(byAge);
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
