import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ApiError } from '../common/api-error';

/**
 * Seams of the request engine to modules that are built separately (SRS 3.7, 3.8). The request module depends on these
 * interfaces only; it carries no Prisma access to stock tables.
 *
 * STOCK_ISSUE_PORT: consumable lines are issued through it. The stock module implements `StockIssuePort` and makes the
 * implementation visible to the whole application under the token STOCK_ISSUE_IMPLEMENTATION, for example in its module:
 *
 *   providers: [StockIssueAdapter, { provide: STOCK_ISSUE_IMPLEMENTATION, useExisting: StockIssueAdapter }],
 *   exports: [STOCK_ISSUE_IMPLEMENTATION],
 *
 * Until it is bound the default port refuses with 503 UNAVAILABLE and a clear message, so a consumable line can never be
 * marked fulfilled without a stock movement. The implementation runs inside the caller's transaction (PrismaService.runInTx
 * joins it), writes the ISSUE movement with `requestId` and the recipient, refuses with 409 INSUFFICIENT_STOCK, and writes
 * its own `stock.issue` audit row.
 */
export const STOCK_ISSUE_PORT = 'REQUESTS_STOCK_ISSUE_PORT';
export const STOCK_ISSUE_IMPLEMENTATION = 'STOCK_ISSUE_IMPLEMENTATION';

export interface StockIssueInput {
  requestId: string;
  requestLineId: string;
  itemModelId: string;
  stockLocationId: string;
  /** Whole units, from the request line. */
  quantity: number;
  /** The person who receives the stock: the requester or the beneficiary. */
  recipientUserId: string;
  /** The fulfiller. */
  performedById: string;
  note?: string;
}

export interface StockIssueResult {
  movementId: string;
  balanceAfter: number;
}

export interface StockIssuePort {
  issue(input: StockIssueInput): Promise<StockIssueResult>;
  /** Records opposite movements for every ISSUE of the request (cancel from IN_FULFILMENT). Returns the new movement ids. */
  reverseIssues(input: { requestId: string; performedById: string; reason: string }): Promise<{ movementIds: string[] }>;
}

/** Default binding: looks the stock module's implementation up lazily, and refuses clearly while there is none. */
@Injectable()
export class UnboundStockIssuePort implements StockIssuePort {
  constructor(private readonly moduleRef: ModuleRef) {}

  private impl(): StockIssuePort {
    try {
      const found = this.moduleRef.get<StockIssuePort>(STOCK_ISSUE_IMPLEMENTATION, { strict: false });
      if (found) return found;
    } catch {
      // not bound
    }
    throw new ApiError('UNAVAILABLE', 'Consumable stock cannot be issued yet: the stock module has not bound StockIssuePort (token STOCK_ISSUE_IMPLEMENTATION)', {
      port: 'StockIssuePort',
    });
  }

  async issue(input: StockIssueInput): Promise<StockIssueResult> {
    return this.impl().issue(input);
  }

  async reverseIssues(input: { requestId: string; performedById: string; reason: string }): Promise<{ movementIds: string[] }> {
    return this.impl().reverseIssues(input);
  }
}

/** LICENSE_SEAT_PORT: seat assignment for LICENSE lines. The licenses module may replace the default (Prisma) binding. */
export const LICENSE_SEAT_PORT = 'REQUESTS_LICENSE_SEAT_PORT';

export interface LicenseSeatPort {
  /** One seat for the user, linked to the request. 409 NO_FREE_SEAT when none is left, 409 CONFLICT when a PER_SEAT user holds one. */
  assign(input: { licenseId: string; userId: string; requestId: string; performedById: string; note?: string }): Promise<{ seatId: string }>;
  /** Revokes the user's open seat of the license (RETURN requests). Returns null when the user holds none. */
  revoke(input: { licenseId: string; userId: string; performedById: string; reason: string }): Promise<{ seatId: string } | null>;
}
