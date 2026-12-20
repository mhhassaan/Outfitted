import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiError } from '../common/api-error';
import { Principal, RequirePermission } from '../common/permissions';
import { PURCHASE_READ, PURCHASE_RECEIVE } from '../purchases/purchase-access.service';
import { ReceiptReader } from './receipt-reader.service';
import { CreateVendorReturnDto, PostGoodsReceiptDto, ReverseGoodsReceiptDto, UpdateVendorReturnDto } from './receipts.dto';
import { ReceiptsService } from './receipts.service';
import { VendorReturnsService } from './vendor-returns.service';
import { WithholdingReport } from './withholding-report.service';

@ApiTags('goods receipts')
@ApiCookieAuth()
@Controller('goods-receipts')
export class ReceiptsController {
  constructor(
    private readonly reader: ReceiptReader,
    private readonly receipts: ReceiptsService,
  ) {}

  @Get()
  @RequirePermission(PURCHASE_READ)
  list(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.reader.receipts(query, principal);
  }

  @Get(':id')
  @RequirePermission(PURCHASE_READ)
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    if (!(await this.reader.findReceipt(id, principal))) throw ApiError.notFound('Goods receipt');
    return this.reader.receipt(id);
  }

  @Post()
  @RequirePermission(PURCHASE_RECEIVE)
  @Audited(AuditAction.RECEIPT_POST)
  async post(@Body() input: PostGoodsReceiptDto, @CurrentPrincipal() principal: Principal) {
    await this.reader.assertOrderWrite(input.purchaseOrderId, principal);
    return this.receipts.post(input, principal.userId);
  }

  @Post(':id/reverse')
  @HttpCode(200)
  @RequirePermission(PURCHASE_RECEIVE)
  @Audited(AuditAction.RECEIPT_REVERSE)
  async reverse(@Param('id', ParseUUIDPipe) id: string, @Body() input: ReverseGoodsReceiptDto, @CurrentPrincipal() principal: Principal) {
    if (!(await this.reader.findReceipt(id, principal, true))) throw ApiError.notFound('Goods receipt');
    return this.receipts.reverse(id, input.reason, principal.userId);
  }
}

@ApiTags('vendor returns')
@ApiCookieAuth()
@Controller('vendor-returns')
export class VendorReturnsController {
  constructor(
    private readonly reader: ReceiptReader,
    private readonly returns: VendorReturnsService,
  ) {}

  @Get()
  @RequirePermission(PURCHASE_READ)
  list(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.reader.vendorReturns(query, principal);
  }

  @Get(':id')
  @RequirePermission(PURCHASE_READ)
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    if (!(await this.reader.findVendorReturn(id, principal))) throw ApiError.notFound('Vendor return');
    return this.reader.vendorReturn(id);
  }

  @Post()
  @RequirePermission(PURCHASE_RECEIVE)
  @Audited(AuditAction.VENDORRETURN_CREATE)
  async create(@Body() input: CreateVendorReturnDto, @CurrentPrincipal() principal: Principal) {
    if (input.goodsReceiptId && !(await this.reader.findReceipt(input.goodsReceiptId, principal, true))) throw ApiError.notFound('Goods receipt');
    return this.returns.create(input, principal.userId);
  }

  @Patch(':id')
  @RequirePermission(PURCHASE_RECEIVE)
  @Audited(AuditAction.VENDORRETURN_UPDATE)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() input: UpdateVendorReturnDto, @CurrentPrincipal() principal: Principal) {
    if (!(await this.reader.findVendorReturn(id, principal, true))) throw ApiError.notFound('Vendor return');
    return this.returns.update(id, input, principal.userId);
  }
}

@ApiTags('reports')
@ApiCookieAuth()
@Controller('reports/receipt-withholding')
export class WithholdingReportController {
  constructor(private readonly report: WithholdingReport) {}

  @Get()
  @RequirePermission('reports.finance')
  get(@Query() query: Record<string, unknown>) {
    return this.report.get(query);
  }
}
