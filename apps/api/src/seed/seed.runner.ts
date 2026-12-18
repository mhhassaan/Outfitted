import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ClsService } from 'nestjs-cls';
import { AuditVerifier, ChainVerification } from '../audit/audit-verifier';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { RbacSeedService } from '../rbac/rbac-seed.service';
import { SettingsService } from '../settings/settings.service';
import { SeedAssetsService } from './seed-assets.service';
import { SeedCatalogueService } from './seed-catalogue.service';
import { SeedMasterService, LocationRefs } from './seed-master.service';
import { SeedPeopleEventsService } from './seed-people-events.service';
import { headKeyOf, planUsers } from './seed-people';
import { SeedLoansService } from './seed-loans.service';
import { SeedRequestsService } from './seed-requests.service';
import { SeedRecorder } from './seed-recorder.service';
import { SeedStockService } from './seed-stock.service';
import { SeedLicensesService } from './seed-licenses.service';
import { SeedMaintenanceService } from './seed-maintenance.service';
import { SeedUsersService } from './seed-users.service';
import { DEMO_PASSWORD, DEPARTMENTS, KITS } from './seed.data';
import { SeedOptions, resolveSeedOptions } from './seed.options';

export interface SeedReport {
  runId: string;
  requestId: string;
  mode: SeedOptions['mode'];
  nodeEnv: string;
  counts: Record<string, { created: number; existing: number }>;
  users: { total: number; created: number };
  verification: ChainVerification;
  ok: boolean;
  deferred: string[];
}

export const DEFERRED = [
  'RETIRED and DISPOSED assets (disposal phase); the register holds about a third of the 4.9.5 volumes',
  'purchase request and quote data (their phases); the seeded requests cover item, license, consumable, return and executive cases but no transfer or laptop-loan request',
  'import batches (import phase)',
];

const SEED_REASON = 'Seed: default value of the settings registry';

/**
 * The Phase 1 seed (SRS 4.9 reduced to Phase 1 scope). Everything is written by the application services as
 * actor IMPORT `seed` with request id `seed-<runid>`, every write has an audit row, and the audit chain is verified
 * at the end. Re-running changes nothing: each row is looked up by its natural key first.
 */
@Injectable()
export class SeedRunner {
  constructor(
    private readonly cls: ClsService,
    private readonly ctx: RequestContext,
    private readonly clock: ClockService,
    private readonly prisma: PrismaService,
    private readonly rbac: RbacSeedService,
    private readonly settings: SettingsService,
    private readonly master: SeedMasterService,
    private readonly catalogue: SeedCatalogueService,
    private readonly users: SeedUsersService,
    private readonly assetSeed: SeedAssetsService,
    private readonly peopleEvents: SeedPeopleEventsService,
    private readonly requestSeed: SeedRequestsService,
    private readonly stockSeed: SeedStockService,
    private readonly licenseSeed: SeedLicensesService,
    private readonly maintenanceSeed: SeedMaintenanceService,
    private readonly loanSeed: SeedLoansService,
    private readonly rec: SeedRecorder,
    private readonly verifier: AuditVerifier,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async run(options: SeedOptions = resolveSeedOptions(process.env), log: (line: string) => void = console.log): Promise<SeedReport> {
    const runId = randomUUID().replace(/-/g, '').slice(0, 12);
    const requestId = `seed-${runId}`;
    this.rec.tally.clear();
    return this.cls.run(async () => {
      this.ctx.setActor({ type: 'IMPORT', id: null, name: 'seed', jobName: 'seed' });
      this.ctx.setMeta({ requestId });
      const { mode } = options;
      log(`seed: run ${runId}, NODE_ENV=${options.nodeEnv}, SEED_MODE=${mode}`);
      if (options.demoPasswords) log(`seed: NOTICE demo accounts use the shared password "${DEMO_PASSWORD}" (development, test and demo only)`);
      if (process.env.SEED_ASSETS) log('seed: SEED_ASSETS is ignored: the register size follows SEED_MODE (about 60 small, 400 full)');

      // 1. Permissions and the eight system roles.
      const ref = await this.rbac.seedReferenceData();
      log(`seed: rbac ${ref.permissionsCreated.length} permissions and ${ref.rolesCreated.length} roles created (${ref.rolesExisting.length} roles existed)`);
      const roleIds = ref.roleIds;

      // 2. Settings: every key of the registry with its default (approver positions follow once the users exist).
      const settingCount = await this.seedSettings();
      log(`seed: settings ${settingCount} written`);

      // 3. Departments, locations, categories, request types, rules.
      const deptIds = await this.master.seedDepartments();
      const loc = await this.master.seedLocations(mode);
      const catIds = await this.master.seedCategories(roleIds);
      await this.master.seedRequestTypes();
      await this.master.seedApprovalRules(roleIds, catIds);

      // 4. Catalogue: item models, kit license products, kits (also in mode none, 4.9 "Modes").
      const vendors = mode !== 'none' ? await this.catalogue.seedVendors(mode) : {};
      const models = await this.catalogue.seedItemModels(mode, catIds);
      const licenses = await this.catalogue.seedKitLicenses(mode, catIds, this.master.nextFirst());
      const kits = await this.catalogue.seedKits(models, licenses);
      for (const k of KITS) for (const dept of k.departments) await this.master.setDepartmentKit(deptIds[dept], kits[k.name]);

      // 5. People and everything that needs them.
      let usersCreated = 0;
      let usersTotal = 0;
      if (mode !== 'none') {
        const r = await this.seedPeople(options, deptIds, loc, log, { models, vendors });
        usersCreated = r.created;
        usersTotal = r.total;
      }

      // 6. The audit chain must verify.
      const verification = await this.verifier.verifyChain();
      const counts = Object.fromEntries(this.rec.tally);
      const ok = verification.ok;
      log(
        ok
          ? `seed: audit chain OK: ${verification.checked} rows, sequence ${verification.firstSequence}..${verification.lastSequence}, head ${verification.headSequence}`
          : `seed: AUDIT_CHAIN_BROKEN at sequence ${verification.firstBreakSequence}`,
      );
      for (const [k, v] of Object.entries(counts)) log(`seed:   ${k.padEnd(16)} created ${String(v.created).padStart(4)}   existing ${String(v.existing).padStart(4)}`);
      log(`seed: deferred to later phases: ${DEFERRED.length} groups (see README, "Seed")`);
      return { runId, requestId, mode, nodeEnv: options.nodeEnv, counts, users: { total: usersTotal, created: usersCreated }, verification, ok, deferred: DEFERRED };
    });
  }

  private async seedSettings(): Promise<number> {
    let written = 0;
    for (const def of this.settings.definitions()) {
      if (def.key.startsWith('approver.')) continue; // set below, they need real users
      const cur = await this.settings.resolve(def.key);
      if (cur.source !== 'DEFAULT') continue;
      await this.settings.set({ key: def.key, value: def.default, reason: SEED_REASON, actorId: null });
      written += 1;
    }
    return written;
  }

  private async seedPeople(
    options: SeedOptions,
    deptIds: Record<string, string>,
    loc: LocationRefs,
    log: (l: string) => void,
    cat: { models: Record<string, string>; vendors: Record<string, string> },
  ): Promise<{ created: number; total: number }> {
    const plan = planUsers(options.mode, this.clock.now());
    const free = new Map<number, typeof loc.desks>();
    for (const n of [1, 2, 3])
      free.set(
        n,
        loc.desks.filter((d) => d.floor === n),
      );
    const ids: Record<string, string> = {};
    let created = 0;
    for (const p of plan) {
      const order = [...p.floors, 1, 2, 3];
      const floor = order.find((n) => (free.get(n)?.length ?? 0) > 0) ?? p.floors[0];
      const desk = free.get(floor)?.shift() ?? null;
      const r = await this.users.create({
        employeeCode: p.employeeCode,
        name: p.name,
        email: p.email,
        departmentId: deptIds[p.dept],
        managerId: p.manager ? ids[p.manager] : null,
        floorLocationId: loc.floors[desk ? desk.floor : floor],
        deskLocationId: desk?.id ?? null,
        jobTitle: p.jobTitle,
        phone: p.phone,
        joinedAt: p.joinedAt,
        employmentType: p.employmentType,
        contractEndsAt: p.contractEndsAt,
        roles: p.roles,
        access: 'demo',
      });
      ids[p.key] = r.id;
      if (r.created) created += 1;
    }
    log(`seed: users ${created} created, ${plan.length - created} existed`);

    // Department heads, then the approver positions (4.9.10, 4.9.11).
    for (const d of DEPARTMENTS) await this.master.setDepartmentHead(deptIds[d.code], ids[headKeyOf(d.code)]);
    const positions: [string, string][] = [
      ['approver.ceo', ids.ceo],
      ['approver.cto', ids.cto],
      ['approver.financeHead', ids.financeHead],
      ['approver.fallback', ids.financeHead],
    ];
    for (const [key, userId] of positions) {
      const cur = await this.settings.resolve(key);
      if (cur.source === 'DEFAULT' || cur.value !== userId) {
        await this.settings.set({ key, value: userId, reason: 'Seed: approver position from the demo roster', actorId: null });
      }
    }
    await this.master.seedStockLocations(loc, ids.store);
    await this.assetSeed.run({ mode: options.mode, models: cat.models, vendors: cat.vendors, loc, users: ids }, log);
    await this.stockSeed.run({ models: cat.models, users: ids }, log);
    // A joiner, a leaver in notice and a mover, through the people services.
    await this.peopleEvents.seed(log);
    // Requests in every state, through the request and approval services with an explicit clock (4.9.12).
    await this.requestSeed.seed(options, log);
    // Software subscriptions, seats, usage, reclaim and one pending renewal (4.9.7).
    await this.licenseSeed.run(options.mode, log);
    // Fault tickets in every status, a loaner, a warranty claim, a retirement recommendation and preventive schedules (4.9.12).
    await this.maintenanceSeed.run({ models: cat.models, users: ids }, log);
    // Pool loans, a reservation queue, an overdue loan and one flagged for loss review (Phase 4).
    await this.loanSeed.run({ mode: options.mode, users: ids }, log);
    return { created, total: plan.length };
  }
}
