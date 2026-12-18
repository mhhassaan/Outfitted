/**
 * The narrow seam between stock adjustments and the shared approval engine (SRS 3.7, 4.5.11).
 *
 * `submit` is called once, inside the transaction that created a PENDING_APPROVAL adjustment. An implementation backed
 * by the engine builds the chain (subject STOCK_ADJUSTMENT, default step: an ADMIN_STORE holder who is not the
 * requester) and writes the Approval rows with `subjectId = adjustment.id`. When Approval rows exist for the adjustment,
 * POST /stock/adjustments/{id}/decision refuses (the chain decides), and the engine calls the
 * StockAdjustmentApprovalHandler on the final approve, an executive override, a reject or a cancel.
 *
 * The default binding (DirectStockApprovalPort) builds no chain: any `stock.approve` holder other than the requester
 * decides through the decision endpoint.
 */
export const STOCK_APPROVAL_PORT = Symbol('STOCK_APPROVAL_PORT');

export interface AdjustmentForApproval {
  id: string;
  number: number;
  stockLocationId: string;
  itemModelId: string;
  delta: string;
  reasonCode: string;
  valueAmount: string;
  percentOfLevel: string;
  requestedById: string;
  note: string | null;
}

export interface StockApprovalPort {
  /** Returns true when a chain was built; false when the adjustment waits for a direct decision. */
  submit(adjustment: AdjustmentForApproval): Promise<{ chain: boolean }>;
}
