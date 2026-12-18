import { Injectable } from '@nestjs/common';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { ApprovalRemindersJob } from '../approvals/approval-reminders.job';
import { DelegationsService } from '../approvals/delegations.service';
import { isWorkingDay, localYmd } from '../approvals/working-days';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { RequestFulfilment } from '../requests/request-fulfilment.service';
import type { CreateRequestBody } from '../requests/requests.dto';
import { RequestsService } from '../requests/requests.service';
import { SettingsService } from '../settings/settings.service';
import { SeedOptions } from './seed.options';
import { DEMO_DOMAIN } from './seed.data';

const DAY = 86_400_000;

/**
 * The in-flight requests of SRS 4.9.12, created through the request and approval services with an explicit clock
 * (`ClockService.runAt`), so the rows carry the dates a live system would have: a request "waiting for 3 working days" was
 * submitted three working days before the run. A request is identified by its reason text, so a second run changes nothing.
 * Audit and notification rows are written by the same services as in the API.
 */
@Injectable()
export class SeedRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly cache: PermissionCacheService,
    private readonly requests: RequestsService,
    private readonly fulfilment: RequestFulfilment,
    private readonly engine: ApprovalEngine,
    private readonly delegations: DelegationsService,
    private readonly reminders: ApprovalRemindersJob,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async user(local: string): Promise<Principal | null> {
    const row = await this.db.user.findUnique({ where: { email: `${local}@${DEMO_DOMAIN}` }, select: { id: true } });
    return row ? this.principalOf(row.id) : null;
  }

  /** A principal with the permissions the user's roles grant, as the API would build it. The seed also lets everyone raise a request for themselves. */
  private async principalOf(userId: string): Promise<Principal | null> {
    const entry = await this.cache.get(userId);
    if (!entry) return null;
    const scopes = new Map<string, Scope>(entry.permissions);
    if (!scopes.has('requests.create')) scopes.set('requests.create', 'OWN');
    return { userId, name: entry.name, sessionId: null, permissions: new Set(scopes.keys()), scopes, roleCodes: entry.roles.map((r) => r.code) };
  }

  private async calendar() {
    return { weekend: await this.settings.get<string[]>('calendar.weekend'), holidays: await this.settings.get<string[]>('calendar.holidays') };
  }

  /** 10:00 company time (05:00 UTC) of the working day that is `n` working days before today; n = 0 is today at 10:00 or the last working day. */
  private async workingDaysAgo(n: number): Promise<Date> {
    const cal = await this.calendar();
    let at = new Date(this.clock.now().getTime());
    let left = n;
    while (left > 0 || !isWorkingDay(localYmd(at), cal)) {
      at = new Date(at.getTime() - DAY);
      if (isWorkingDay(localYmd(at), cal)) left -= 1;
    }
    at.setUTCHours(5, 0, 0, 0);
    return at;
  }

  private at<T>(when: Date, fn: () => Promise<T>): Promise<T> {
    return this.clock.runAt(when, fn);
  }

  private async typeId(code: string): Promise<string | null> {
    return (await this.db.requestType.findFirst({ where: { code, archivedAt: null }, select: { id: true } }))?.id ?? null;
  }

  /** The first of the named models that exists (the small register has fewer models than the full one). */
  private async modelId(...names: string[]): Promise<string | null> {
    for (const name of names) {
      const found = await this.db.itemModel.findFirst({ where: { name: { contains: name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } });
      if (found) return found.id;
    }
    return null;
  }

  private async exists(reason: string): Promise<boolean> {
    return (await this.db.request.count({ where: { reason } })) > 0;
  }

  /** Creates (and optionally submits) a request unless one with the same reason exists. */
  private async raise(who: Principal | null, typeCode: string, reason: string, lines: CreateRequestBody['lines'] | null, when: Date, extra: Partial<CreateRequestBody> = {}, submit = true) {
    const typeId = await this.typeId(typeCode);
    if (!who || !typeId || !lines || lines.length === 0 || (await this.exists(reason))) return null;
    const created = await this.at(when, () => this.requests.create({ requestTypeId: typeId, reason, lines, submit, ...extra }, who));
    return created;
  }

  /** The step that is waiting now, decided by the user it names (the approver of the saved chain). */
  private async decide(requestId: string, decision: 'APPROVE' | 'REJECT', when: Date, comment: string): Promise<boolean> {
    const step = await this.db.approval.findFirst({
      where: { subjectType: 'REQUEST', subjectId: requestId, status: { in: ['PENDING', 'ESCALATED'] } },
      orderBy: [{ stepOrder: 'asc' }, { attempt: 'desc' }],
    });
    if (!step) return false;
    const approver = await this.principalOf(step.approverId);
    if (!approver) return false;
    await this.at(when, () => this.engine.decide(step.id, decision, { comment }, approver));
    return true;
  }

  private async approveAll(requestId: string, start: Date, comment = 'Approved') {
    let when = start;
    for (let i = 0; i < 6; i++) {
      when = new Date(when.getTime() + 3_600_000);
      if (!(await this.decide(requestId, 'APPROVE', when, comment))) return;
    }
  }

  private async stockAsset(modelId: string | null) {
    if (!modelId) return null;
    return this.db.asset.findFirst({ where: { itemModelId: modelId, status: 'IN_STOCK' }, orderBy: { tag: 'asc' }, select: { id: true, tag: true } });
  }

  private async fulfilLines(requestId: string, who: Principal | null, when: Date, lines: { lineId: string; assetId: string }[], early = false) {
    if (!who || lines.length === 0) return;
    await this.at(when, () => this.fulfilment.fulfil(requestId, { lines, urgentBeforeApproval: early || undefined }, who));
  }

  async seed(options: Pick<SeedOptions, 'mode'>, log: (line: string) => void): Promise<void> {
    if (options.mode === 'none') return;
    const full = options.mode === 'full';
    const [employee, designer, sales, ceo, it, store, financeHead, finance] = await Promise.all(
      ['employee', 'designer', 'sales', 'ceo', 'it', 'store', 'finance.head', 'finance'].map((n) => this.user(n)),
    );
    if (!employee || !designer || !sales || !ceo || !it) {
      log('seed: demo users missing, requests skipped');
      return;
    }
    const before = await this.db.request.count();
    const monitor = await this.modelId('27UP550');
    const headset = await this.modelId('H390', 'Evolve2 40');
    const jabra = await this.modelId('Evolve2 40');
    const chair = await this.modelId('Ergonomic mesh chair');
    const webcam = await this.modelId('C920');
    const pens = await this.modelId('Ball pens');
    const claude = (await this.db.softwareLicense.findFirst({ where: { name: { contains: 'Claude Code', mode: 'insensitive' }, archivedAt: null }, select: { id: true } }))?.id ?? null;
    const line = (itemModelId: string | null, quantity = 1) => (itemModelId ? [{ itemModelId, quantity }] : null);
    const d3 = await this.workingDaysAgo(3);
    const d6 = await this.workingDaysAgo(6);
    const d5 = await this.workingDaysAgo(5);
    const d2 = await this.workingDaysAgo(2);
    const d1 = await this.workingDaysAgo(1);
    const d8 = await this.workingDaysAgo(8);

    // 1. Drafts and pending steps.
    await this.raise(employee, 'NEW_ITEM', 'Second monitor for design review work', line(monitor), d1);
    await this.raise(designer, 'NEW_ITEM', 'Headset for remote design calls (draft)', line(headset), d1, {}, false);
    await this.raise(sales, 'SOFTWARE', 'Claude Code seat for proposal drafting', claude ? [{ softwareLicenseId: claude, quantity: 1 }] : null, d3);

    // 2. Approved and being fulfilled.
    const approvedHeadset = await this.raise(designer, 'NEW_ITEM', 'Headset for client calls from the design studio', line(headset), d2);
    if (approvedHeadset) await this.approveAll(approvedHeadset.id as string, d2);
    const pensRequest = await this.raise(designer, 'CONSUMABLE', 'Ball pens for the design studio drawers', line(pens, 2), d2);
    if (pensRequest) await this.approveAll(pensRequest.id as string, d2);

    const chairLines = [chair, headset].filter((m): m is string => !!m).map((m) => ({ itemModelId: m, quantity: 1 }));
    const inFulfilment = await this.raise(employee, 'NEW_ITEM', 'Ergonomic chair and spare headset for the new desk', chairLines.length === 2 ? chairLines : null, d3);
    if (inFulfilment) {
      await this.approveAll(inFulfilment.id as string, d3);
      const detail = await this.requests.detailById(inFulfilment.id as string);
      const first = detail.lines[0] as { id: string; itemModelId?: string | null };
      const asset = await this.stockAsset(chair);
      if (asset) await this.fulfilLines(inFulfilment.id as string, store, d2, [{ lineId: first.id, assetId: asset.id }]);
    }

    // 3. Urgent, fulfilled before approval (BR-025): the approval is still pending.
    const urgent = await this.raise(employee, 'NEW_ITEM', 'Webcam died before the client demo tomorrow', line(webcam), d1, {
      urgent: true,
      urgentReason: 'Client demo tomorrow morning needs a working camera',
    });
    if (urgent) {
      const asset = await this.stockAsset(webcam);
      const detail = await this.requests.detailById(urgent.id as string);
      if (asset) await this.fulfilLines(urgent.id as string, it, d1, [{ lineId: (detail.lines[0] as { id: string }).id, assetId: asset.id }], true);
    }

    // 4. An open return request: the first asset the employee holds.
    const held = await this.db.asset.findFirst({ where: { currentHolderId: employee.userId, status: 'ASSIGNED' }, orderBy: { tag: 'asc' }, select: { id: true } });
    if (held) await this.raise(employee, 'RETURN', 'Returning the old docking station after the desk move', [{ assetId: held.id, quantity: 1 }], d1);

    // 5. The CEO's own request goes to the Finance head, never to the CEO.
    await this.raise(ceo, 'NEW_ITEM', 'Second headset for the board room calls', line(jabra), d1);

    // 6. History: completed, rejected, overridden.
    const done = await this.raise(designer, 'NEW_ITEM', 'Headset replacement for the studio, completed last week', line(headset), d8);
    if (done) {
      await this.approveAll(done.id as string, d8);
      const detail = await this.requests.detailById(done.id as string);
      const asset = await this.stockAsset(headset);
      if (asset) await this.fulfilLines(done.id as string, it, new Date(d8.getTime() + DAY), [{ lineId: (detail.lines[0] as { id: string }).id, assetId: asset.id }]);
    }
    const rejected = await this.raise(sales, 'NEW_ITEM', 'Large monitor for the sales corner, rejected', line(monitor), d6);
    if (rejected) await this.decide(rejected.id as string, 'REJECT', new Date(d6.getTime() + 3_600_000), 'Not in this quarter budget, please resubmit in January');
    const overridden = await this.raise(employee, 'NEW_ITEM', 'Monitor for the demo room, approved by override', line(monitor), d5);
    if (overridden) {
      const step = await this.db.approval.findFirst({ where: { subjectType: 'REQUEST', subjectId: overridden.id as string, status: 'PENDING' } });
      if (step) await this.at(new Date(d5.getTime() + 2 * 3_600_000), () => this.engine.override(step.id, 'Approved ahead by the CEO for the customer visit', ceo));
    }

    // 7. Full mode: one escalated request and an approved license request.
    if (full) {
      const escalated = await this.raise(sales, 'NEW_ITEM', 'Headset for the sales team, waiting five working days', line(headset), d5);
      if (escalated) {
        const step = await this.db.approval.findFirst({ where: { subjectType: 'REQUEST', subjectId: escalated.id as string, status: 'PENDING' } });
        if (step) await this.at(await this.workingDaysAgo(0), () => this.engine.escalate(step.id, this.clock.now()));
      }
      const license = await this.raise(designer, 'SOFTWARE', 'Claude Code seat for the design tools team', claude ? [{ softwareLicenseId: claude, quantity: 1 }] : null, d2);
      if (license) await this.approveAll(license.id as string, d2);
    }

    // 8. The Finance head is away: a delegation to the accounts officer that started yesterday.
    if (financeHead && finance && (await this.db.delegation.count({ where: { delegatorId: financeHead.userId, delegateId: finance.userId } })) === 0) {
      const start = new Date(this.clock.now().getTime() - DAY);
      await this.at(start, () =>
        this.delegations.create(
          { delegateId: finance.userId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3 * DAY).toISOString(), reason: 'Seed: the Finance head is on leave for three days' },
          financeHead,
        ),
      );
    }

    // 9. One reminder pass at today's date: reminds the 3 day wait and escalates the older steps, as the daily job would.
    const created = (await this.db.request.count()) - before;
    if (created > 0) await this.reminders.run({ asOf: null, triggeredBy: 'SCHEDULE' });
    log(`seed: requests ${created} created (${before + created} in total)`);
  }
}
