import { Injectable } from '@nestjs/common';
import { AdjustmentForApproval, StockApprovalPort } from './stock-approval.port';

/** No approval engine yet: the adjustment waits for a `stock.approve` holder to decide it directly. */
@Injectable()
export class DirectStockApprovalPort implements StockApprovalPort {
  async submit(_adjustment: AdjustmentForApproval): Promise<{ chain: boolean }> {
    return { chain: false };
  }
}
