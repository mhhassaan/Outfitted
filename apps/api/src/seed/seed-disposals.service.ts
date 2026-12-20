import { Injectable } from '@nestjs/common';
import { AssetsService } from '../assets/assets.service';
import { AssignmentsService } from '../assets/assignments.service';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { DisposalsService } from '../disposals/disposals.service';
import { AttachmentsService } from '../master/attachments/attachments.service';
import { PrismaService } from '../prisma/prisma.service';
import { demoPdf, SeedWorkflows } from './seed-workflows';

const LAPTOP = 'DEMO-DISPOSAL-LAPTOP';
const MONITOR = 'DEMO-DISPOSAL-MONITOR';
const LOST = 'DEMO-WRITEOFF-LAPTOP';
const CERTIFICATE = 'demo-monitor-recycling-certificate.pdf';
const DAY = 86_400_000;

interface SeedDisposalsInput {
  locationId: string;
  models: Record<string, string>;
  itId: string;
  holderId: string;
  managerId: string;
}

@Injectable()
export class SeedDisposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly assets: AssetsService,
    private readonly assignments: AssignmentsService,
    private readonly disposals: DisposalsService,
    private readonly attachments: AttachmentsService,
    private readonly flow: SeedWorkflows,
  ) {}

  async run(input: SeedDisposalsInput, log: (line: string) => void): Promise<void> {
    const db = this.prisma.client;
    const plans = [
      { serial: LAPTOP, method: 'RESALE', model: 'Laptop|ThinkPad T14 Gen 4', purchaseCost: '200000', age: 1600 },
      { serial: MONITOR, method: 'SCRAP', model: 'Monitor|P2423D 24 inch QHD', purchaseCost: '45000', age: 2200 },
      { serial: LOST, method: 'WRITE_OFF', model: 'Laptop|Latitude 5440', purchaseCost: '210000', age: 400 },
    ] as const;
    const [existing, it] = await Promise.all([
      db.asset.findMany({
        where: { serial: { in: plans.map((plan) => plan.serial) } },
        select: { id: true, serial: true, status: true, disposalsByAsset: { select: { id: true, method: true, status: true }, orderBy: { createdAt: 'desc' } } },
      }),
      this.flow.principal(input.itId),
    ]);
    const bySerial = new Map(existing.map((asset) => [asset.serial, asset]));
    let created = 0;
    for (const plan of plans) {
      log(`seed: disposal ${plan.serial}`);
      let asset = bySerial.get(plan.serial);
      if (!asset) {
        const itemModelId = input.models[plan.model];
        if (!itemModelId) throw new Error(`Seed disposal item model is missing: ${plan.model}`);
        const purchaseDate = new Date(this.clock.now().getTime() - plan.age * DAY).toISOString().slice(0, 10);
        const result = (await this.flow.as(it, () =>
          this.assets.create(
            {
              itemModelId,
              serial: plan.serial,
              condition: 'FAIR',
              purchaseDate,
              inServiceDate: purchaseDate,
              purchaseCost: plan.purchaseCost,
              currency: 'PKR',
              ...(plan.serial === MONITOR ? { salvageValue: '3000' } : {}),
              locationId: input.locationId,
              customFields: {},
            },
            it,
          ),
        )) as { id: string };
        asset = { id: result.id, serial: plan.serial, status: 'IN_STOCK', disposalsByAsset: [] };
      }

      let disposal = asset.disposalsByAsset.find(({ method }) => method === plan.method);
      if (!disposal) {
        if (plan.method === 'WRITE_OFF') {
          if (asset.status === 'IN_STOCK') {
            await this.flow.as(it, () => this.assignments.assign(asset.id, { userId: input.holderId, conditionOut: 'FAIR' }, it));
          }
          const holder = await this.flow.principal(input.holderId);
          disposal = await this.flow.as(holder, () =>
            this.disposals.reportLost(holder, asset.id, {
              reason: 'The laptop could not be located after the team returned from the off-site workshop.',
            }),
          );
        } else {
          const reason =
            plan.method === 'SCRAP' ? 'The monitor panel failed and replacement parts are no longer available.' : 'The laptop has reached the end of its useful life and was set aside for resale.';
          disposal = await this.flow.as(it, () => this.disposals.propose(it, { assetId: asset.id, method: plan.method, reason }));
        }
        created += 1;
      }

      if (plan.method === 'SCRAP') {
        if (disposal.status === 'PROPOSED') {
          await this.flow.approve(await this.flow.pending('DISPOSAL', disposal.id));
          disposal.status = 'APPROVED';
        }
        if (disposal.status === 'APPROVED') await this.finishScrap(disposal.id, it);
      }

      if (plan.method === 'WRITE_OFF' && disposal.status === 'PROPOSED') {
        const [managerStep] = await this.flow.pending('WRITE_OFF', disposal.id);
        if (managerStep?.approverId === input.managerId) {
          await this.flow.decide(managerStep, 'APPROVE', 'Reviewed the incident report and confirmed the laptop is missing.');
        }
      }
    }
    log(`seed: disposals and write-offs ${created} created, ${plans.length - created} existed`);
  }

  private async finishScrap(id: string, it: Principal): Promise<void> {
    const existing = await this.prisma.client.attachment.findFirst({
      where: { ownerType: 'DISPOSAL', ownerId: id, fileName: CERTIFICATE, kind: 'CERTIFICATE' },
      select: { id: true },
    });
    await this.flow.as(it, async () => {
      const attachment =
        existing ??
        (await this.attachments.upload(
          await demoPdf('Monitor recycling certificate', CERTIFICATE, 'GreenCycle E-Waste accepted one failed monitor for certified recycling.'),
          { ownerType: 'DISPOSAL', ownerId: id, kind: 'CERTIFICATE' },
          it,
        ));
      await this.disposals.complete(it, id, {
        reason: 'The recycler took custody of the monitor and issued the disposal certificate.',
        counterparty: 'GreenCycle E-Waste',
        proceeds: '0',
        certificateAttachmentId: attachment.id,
      });
    });
  }
}
