import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { PurchaseOrdersService } from '../purchases/purchase-orders.service';
import { PurchaseQuotesService } from '../purchases/purchase-quotes.service';
import { PurchasesService } from '../purchases/purchases.service';
import { ReceiptsService } from '../receipts/receipts.service';
import { VendorReturnsService } from '../receipts/vendor-returns.service';
import { demoPdf, SeedWorkflows } from './seed-workflows';
import type { SeedMode } from './seed.options';

const WITH_QUOTES = 'Additional chairs and paper for the new training room';
const SOFTWARE = 'Additional Claude Code seats for the new engineering team';
const REJECTED = 'Replace the meeting room chairs ahead of the client visit';
const EXECUTIVE = 'Urgent Claude Code expansion for the Friday release';
const TOP_BAND = 'New collaboration space furniture, exactly PKR 500,000';
const SHORT_CLOSE = 'Replace faulty monitors in the development lab';
const REVERSED = 'Replace the spare display at the training desk';

const purchaseSelect = {
  id: true,
  justification: true,
  status: true,
  selectedQuoteId: true,
  purchaseQuotesByPurchaseRequest: { select: { id: true, quoteRef: true } },
  purchaseOrdersByPurchaseRequest: { select: { id: true, status: true } },
} satisfies Prisma.PurchaseRequestSelect;
type SeedPurchase = Prisma.PurchaseRequestGetPayload<{ select: typeof purchaseSelect }>;

type RequestLine = NonNullable<Parameters<PurchasesService['create']>[0]['lines']>[number];
type SeedPurchasePlan = {
  justification: string;
  vendorId: string;
  lines: RequestLine[];
  decision: 'approve' | 'pending' | 'reject' | 'override';
  delivery?: 'partial' | 'short' | 'reverse';
};

interface SeedPurchasesInput {
  mode: SeedMode;
  departmentId: string;
  models: Record<string, string>;
  vendors: Record<string, string>;
  licenseId: string;
  storeId: string;
  ceoId: string;
}

@Injectable()
export class SeedPurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchases: PurchasesService,
    private readonly quotes: PurchaseQuotesService,
    private readonly orders: PurchaseOrdersService,
    private readonly receipts: ReceiptsService,
    private readonly returns: VendorReturnsService,
    private readonly approvals: ApprovalEngine,
    private readonly flow: SeedWorkflows,
  ) {}

  async run(input: SeedPurchasesInput, log: (line: string) => void): Promise<void> {
    const { models, vendors, licenseId } = input;
    const hardwareVendor = vendors['Peripheral House'];
    const furnitureVendor = vendors['Karachi Furniture Works'];
    const softwareVendor = vendors['CloudLicense Resellers'] ?? vendors['Techzone Computers'];
    const chair = models['Chair|Ergonomic mesh chair'];
    const paper = models['Stationery|A4 paper ream'];
    const monitor = models['Monitor|P2423D 24 inch QHD'];
    const item = (itemModelId: string, description: string, quantity: number, estimatedUnitCost: number): RequestLine => ({
      itemModelId,
      description,
      quantity,
      estimatedUnitCost,
      taxRate: 0,
    });
    const software = (description: string, estimatedUnitCost: number): RequestLine => ({
      softwareLicenseId: licenseId,
      description,
      quantity: 1,
      estimatedUnitCost,
      taxRate: 0,
    });
    const plans: SeedPurchasePlan[] = [
      {
        justification: WITH_QUOTES,
        vendorId: furnitureVendor,
        lines: [item(chair, 'Ergonomic mesh chair', 6, 40000), item(paper, 'A4 paper ream', 40, 1500)],
        decision: 'approve',
        delivery: 'partial',
      },
      { justification: SOFTWARE, vendorId: softwareVendor, lines: [software('Additional Claude Code seats', 90000)], decision: 'pending' },
      { justification: REJECTED, vendorId: furnitureVendor, lines: [item(chair, 'Ergonomic mesh chair', 2, 42000)], decision: 'reject' },
      { justification: EXECUTIVE, vendorId: softwareVendor, lines: [software('Urgent Claude Code expansion', 650000)], decision: 'override' },
    ];
    if (input.mode === 'full') {
      plans.push(
        { justification: TOP_BAND, vendorId: furnitureVendor, lines: [item(chair, 'Ergonomic mesh chair', 10, 50000)], decision: 'pending' },
        { justification: SHORT_CLOSE, vendorId: hardwareVendor, lines: [item(monitor, 'Dell P2423D 24 inch QHD', 4, 50000)], decision: 'approve', delivery: 'short' },
        { justification: REVERSED, vendorId: hardwareVendor, lines: [item(monitor, 'Dell P2423D 24 inch QHD', 1, 45000)], decision: 'approve', delivery: 'reverse' },
      );
    }

    const db = this.prisma.client;
    const [rows, store, stock] = await Promise.all([
      db.purchaseRequest.findMany({ where: { requesterId: input.storeId, justification: { in: plans.map((plan) => plan.justification) } }, select: purchaseSelect }),
      this.flow.principal(input.storeId),
      db.stockLocation.findFirstOrThrow({ where: { name: 'Central Store', archivedAt: null }, select: { id: true, locationId: true } }),
    ]);
    const known = new Map(rows.map((row) => [row.justification, row]));
    let created = 0;
    for (const [index, plan] of plans.entries()) {
      log(`seed: purchase ${index + 1}/${plans.length} ${plan.justification}`);
      let row = known.get(plan.justification);
      if (!row) {
        const result = await this.flow.as(store, () =>
          this.purchases.create(
            {
              departmentId: input.departmentId,
              justification: plan.justification,
              vendorId: plan.vendorId,
              lines: plan.lines,
              ...(plan.justification === EXECUTIVE || plan.justification === TOP_BAND || plan.justification === SHORT_CLOSE
                ? { quoteExceptionReason: 'The current supplier can match the existing items and meet our delivery date.' }
                : {}),
            },
            store,
          ),
        );
        row = await db.purchaseRequest.findUniqueOrThrow({ where: { id: result.id }, select: purchaseSelect });
        created += 1;
      }

      if (row.status === 'DRAFT') {
        if (plan.justification === WITH_QUOTES && !row.selectedQuoteId) {
          await this.addQuotes(row, [furnitureVendor, vendors['Techzone Computers'], hardwareVendor], store);
        }
        await this.flow.as(store, () => this.purchases.submit(row.id, store));
        row.status = 'PENDING_APPROVAL';
      }

      if (row.status === 'PENDING_APPROVAL' && plan.decision !== 'pending') {
        const steps = await this.flow.pending('PURCHASE', row.id);
        if (steps.length && plan.decision === 'override') {
          const ceo = await this.flow.principal(input.ceoId);
          await this.flow.as(ceo, () => this.approvals.override(steps[0].id, 'Vendor offer ends today, needed for the Friday release', ceo));
        } else if (steps.length && plan.decision === 'reject') {
          await this.flow.decide(steps[0], 'REJECT', 'The current chairs passed inspection and can remain in service.');
        } else if (plan.decision === 'approve') {
          await this.flow.approve(steps);
          row.status = 'APPROVED';
        }
      }

      if (plan.delivery) await this.deliver(row, plan.delivery, plan.vendorId, stock, store, { chair, paper, monitor });
    }
    log(`seed: purchases ${created} created, ${plans.length - created} existed`);
  }

  private async addQuotes(row: SeedPurchase, vendors: string[], store: Principal): Promise<void> {
    const known = new Map(row.purchaseQuotesByPurchaseRequest.map((quote) => [quote.quoteRef, quote.id]));
    let selectedQuoteId: string | undefined;
    await this.flow.as(store, async () => {
      for (const [index, vendorId] of vendors.entries()) {
        const quoteRef = `DEMO-TRAINING-Q${index + 1}`;
        const amount = 300000 + 12000 * index;
        let id = known.get(quoteRef);
        if (!id) {
          const file = await demoPdf('Training room supply quote', `${quoteRef}.pdf`, `${quoteRef}: chairs and A4 paper, PKR ${amount} gross.`);
          const quote = await this.quotes.add(row.id, { vendorId, quoteRef, amount }, file, store);
          id = quote.id;
        }
        if (index === 0) selectedQuoteId = id;
      }
      if (!selectedQuoteId) throw new Error('The training room purchase has no selected quote');
      await this.quotes.select(row.id, selectedQuoteId, {}, store);
    });
  }

  private async deliver(
    row: SeedPurchase,
    delivery: NonNullable<SeedPurchasePlan['delivery']>,
    vendorId: string,
    stock: { id: string; locationId: string | null },
    store: Principal,
    models: { chair: string; paper: string; monitor: string },
  ): Promise<void> {
    const db = this.prisma.client;
    let order = row.purchaseOrdersByPurchaseRequest[0];
    if (!order) {
      if (row.status !== 'APPROVED') return;
      const result = await this.flow.as(store, () => this.purchases.createOrder(row.id, store, vendorId));
      order = { id: result.id, status: 'DRAFT' };
    }
    if (order.status === 'DRAFT') {
      await this.flow.as(store, () => this.orders.issue(order.id, store));
      order.status = 'ISSUED';
    }

    const invoiceRef = { partial: 'DEMO-TRAINING-INV', short: 'DEMO-MONITOR-SHORT-INV', reverse: 'DEMO-REVERSE-INV' }[delivery];
    const existingReceipt = await db.goodsReceipt.findFirst({ where: { purchaseOrderId: order.id, invoiceRef }, select: { id: true, status: true } });
    let receipt = existingReceipt;
    if (!receipt && ['ISSUED', 'PARTIALLY_RECEIVED'].includes(order.status)) {
      const orderLines = await db.purchaseOrderLine.findMany({ where: { purchaseOrderId: order.id }, select: { id: true, itemModelId: true, unitPrice: true } });
      const lineOf = (modelId: string, quantityReceived: number) => {
        const line = orderLines.find((candidate) => candidate.itemModelId === modelId);
        if (!line) throw new Error(`Seed purchase order ${order.id} is missing a receipt line`);
        return { purchaseOrderLineId: line.id, quantityReceived, unitCost: Number(line.unitPrice) };
      };
      const lines =
        delivery === 'partial'
          ? [
              {
                ...lineOf(models.chair, 2),
                quantityRejected: 1,
                rejectionReason: 'One chair arrived with a cracked base.',
                locationId: stock.locationId ?? undefined,
                debitNoteRef: 'DEMO-TRAINING-DN',
              },
              lineOf(models.paper, 10),
            ]
          : [
              {
                ...lineOf(models.monitor, delivery === 'short' ? 2 : 1),
                locationId: stock.locationId ?? undefined,
                serials: [delivery === 'short' ? 'DEMO-SHORT-MON-1' : 'DEMO-REVERSE-MON-1'],
                ...(delivery === 'short' ? { quantityRejected: 1, rejectionReason: 'One screen was cracked in transit.', debitNoteRef: 'DEMO-MONITOR-DN' } : {}),
              },
            ];
      const posted = await this.flow.as(store, () => this.receipts.post({ purchaseOrderId: order.id, invoiceRef, stockLocationId: stock.id, withholdingTaxRate: 4, lines }, store.userId));
      receipt = { id: posted.id, status: 'POSTED' };
    }
    if (!receipt) return;

    if (delivery === 'reverse' && receipt.status === 'POSTED') {
      await this.flow.as(store, () => this.receipts.reverse(receipt.id, 'The delivery note was entered against the wrong consignment.', store.userId));
    }
    if (delivery === 'short' && receipt.status === 'POSTED') await this.closeShort(order.id, order.status, receipt.id, store);
  }

  private async closeShort(orderId: string, status: string, receiptId: string, store: Principal): Promise<void> {
    const db = this.prisma.client;
    const vendorReturn = await db.vendorReturn.findFirst({
      where: { goodsReceiptLine: { goodsReceiptId: receiptId }, debitNoteRef: 'DEMO-MONITOR-DN' },
      select: { id: true, status: true },
    });
    if (vendorReturn) {
      await this.flow.as(store, async () => {
        if (vendorReturn.status === 'OPEN') await this.returns.update(vendorReturn.id, { status: 'SENT' }, store.userId);
        if (vendorReturn.status === 'OPEN' || vendorReturn.status === 'SENT') {
          await this.returns.update(vendorReturn.id, { status: 'CREDITED', creditAmount: 50000 }, store.userId);
        }
      });
    }
    if (status === 'SHORT_CLOSED') return;
    let steps = await this.flow.pending('PO_SHORT_CLOSE', orderId);
    if (steps.length === 0) {
      await this.flow.as(store, () => this.orders.shortClose(orderId, { reason: 'The supplier has discontinued this monitor and cannot fill the balance.' }, store));
      steps = await this.flow.pending('PO_SHORT_CLOSE', orderId);
    }
    await this.flow.approve(steps);
  }
}
