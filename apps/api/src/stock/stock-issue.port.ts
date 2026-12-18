/** What the request fulfilment needs from stock (SRS FR-STK-007). Bind with `{ provide: STOCK_ISSUE_PORT, useExisting: StockIssueService }`. */
export const STOCK_ISSUE_PORT = Symbol('STOCK_ISSUE_PORT');

export interface IssueForRequestLineInput {
  requestId: string;
  requestLineId: string;
  itemModelId: string;
  /** Pieces, in the stock unit of the item model. */
  quantity: number | string;
  /** The requester or beneficiary who receives the items. */
  recipientUserId: string;
  /** Defaults to the active Central Store (the only active STORE, or the first by name). */
  stockLocationId?: string;
  /** Acting user; defaults to the signed-in user of the current request. */
  performedById?: string;
}

export interface IssuedStock {
  movementId: string;
  stockLocationId: string;
  quantity: string;
  balanceAfter: string;
  unitCost: string | null;
}

export interface StockIssuePort {
  /**
   * Writes one ISSUE movement linked to the request (`requestId`, reference `request-line:<id>`) and lowers the level.
   * Runs in the transaction of the caller (PrismaService.runInTx joins it), so a failure rolls the fulfilment back.
   * Throws 409 INSUFFICIENT_STOCK when the level cannot cover it, leaving the level unchanged. It does not touch the
   * request line: the caller records the fulfilled quantity. Reversing the movement (POST /stock/movements/{id}/reverse)
   * gives the quantity back to the line and tells the recipient.
   */
  issueForRequestLine(input: IssueForRequestLineInput): Promise<IssuedStock>;
}

/** Reference written on the movement of a request line issue; the reversal reads the line id back from it. */
export const REQUEST_LINE_REFERENCE_PREFIX = 'request-line:';
