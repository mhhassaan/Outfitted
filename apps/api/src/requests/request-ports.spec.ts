import { ModuleRef } from '@nestjs/core';
import { ApiError } from '../common/api-error';
import { STOCK_ISSUE_IMPLEMENTATION, StockIssuePort, UnboundStockIssuePort } from './request-ports';

const input = { requestId: 'r', requestLineId: 'l', itemModelId: 'm', stockLocationId: 's', quantity: 1, recipientUserId: 'u', performedById: 'p' };

describe('UnboundStockIssuePort', () => {
  it('refuses with UNAVAILABLE while the stock module has bound nothing', async () => {
    const moduleRef = {
      get: () => {
        throw new Error('not found');
      },
    } as unknown as ModuleRef;
    const port = new UnboundStockIssuePort(moduleRef);
    await expect(port.issue(input)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(port.reverseIssues({ requestId: 'r', performedById: 'p', reason: 'cancelled' })).rejects.toBeInstanceOf(ApiError);
  });

  it('delegates to the implementation registered under STOCK_ISSUE_IMPLEMENTATION', async () => {
    const impl: StockIssuePort = {
      issue: jest.fn().mockResolvedValue({ movementId: 'mv', balanceAfter: 4 }),
      reverseIssues: jest.fn().mockResolvedValue({ movementIds: ['x'] }),
    };
    const get = jest.fn().mockReturnValue(impl);
    const port = new UnboundStockIssuePort({ get } as unknown as ModuleRef);
    await expect(port.issue(input)).resolves.toEqual({ movementId: 'mv', balanceAfter: 4 });
    await expect(port.reverseIssues({ requestId: 'r', performedById: 'p', reason: 'cancelled' })).resolves.toEqual({ movementIds: ['x'] });
    expect(get).toHaveBeenCalledWith(STOCK_ISSUE_IMPLEMENTATION, { strict: false });
  });
});
