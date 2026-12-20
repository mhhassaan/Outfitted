import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { parseIfMatch } from '../assets/assets.controller';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { Authenticated, Principal, RequirePermission } from '../common/permissions';
import { MAX_ATTACHMENT_BYTES } from '../master/attachments/attachments.service';
import { PURCHASE_CREATE, PURCHASE_RECEIVE } from './purchase-access.service';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchaseQuotesService } from './purchase-quotes.service';
import { AddQuoteBody, ChangeOrderBody, CreateOrderBody, CreatePurchaseBody, PurchaseReasonBody, RemoveQuoteBody, SelectQuoteBody, UpdatePurchaseBody } from './purchases.dto';
import { PurchasesService } from './purchases.service';

@ApiTags('purchase requests')
@ApiCookieAuth()
@Controller('purchase-requests')
export class PurchasesController {
  constructor(
    private readonly purchases: PurchasesService,
    private readonly quotes: PurchaseQuotesService,
  ) {}

  @Get()
  @Authenticated()
  @ApiOperation({ summary: 'List purchase requests in the caller’s scope or approval history' })
  list(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.purchases.list(query, principal);
  }

  @Post()
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_REQUEST_CREATE)
  @ApiOperation({ summary: 'Create a purchase request from lines or an existing source' })
  create(@Body() body: CreatePurchaseBody, @CurrentPrincipal() principal: Principal) {
    return this.purchases.create(body, principal);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'Read a purchase request with its quotes, approvals, orders and receipt timeline' })
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.purchases.get(id, principal);
  }

  @Patch(':id')
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_REQUEST_UPDATE)
  @ApiOperation({ summary: 'Change a draft purchase request' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdatePurchaseBody, @Headers('if-match') version: string | undefined, @CurrentPrincipal() principal: Principal) {
    return this.purchases.update(id, body, principal, parseIfMatch(version));
  }

  @Post(':id/submit')
  @HttpCode(200)
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_REQUEST_SUBMIT)
  @ApiOperation({ summary: 'Submit a draft purchase for approval using its gross total' })
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.purchases.submit(id, principal);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_REQUEST_CANCEL)
  @ApiOperation({ summary: 'Cancel a purchase before any receipts have been posted' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: PurchaseReasonBody, @CurrentPrincipal() principal: Principal) {
    return this.purchases.cancel(id, body, principal);
  }

  @Post(':id/create-order')
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_ORDER_CREATE)
  @ApiOperation({ summary: 'Create a draft order for an approved purchase' })
  createOrder(@Param('id', ParseUUIDPipe) id: string, @Body() body: CreateOrderBody, @CurrentPrincipal() principal: Principal) {
    return this.purchases.createOrder(id, principal, body?.vendorId);
  }

  @Get(':id/quotes')
  @Authenticated()
  @ApiOperation({ summary: 'List quotes attached to a purchase request' })
  listQuotes(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.quotes.list(id, principal);
  }

  @Post(':id/quotes')
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_QUOTE_ADD)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'vendorId', 'quoteRef', 'amount'],
      properties: {
        file: { type: 'string', format: 'binary' },
        vendorId: { type: 'string', format: 'uuid' },
        quoteRef: { type: 'string' },
        amount: { type: 'string' },
        currency: { type: 'string' },
        validUntil: { type: 'string', format: 'date' },
      },
    },
  })
  @ApiOperation({ summary: 'Attach a quote to a draft purchase' })
  addQuote(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() body: AddQuoteBody, @CurrentPrincipal() principal: Principal) {
    return this.quotes.add(id, body, file, principal);
  }

  @Post(':id/quotes/:quoteId/select')
  @HttpCode(200)
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_QUOTE_SELECT)
  @ApiOperation({ summary: 'Select a quote and apply the agreed prices and vendor' })
  selectQuote(@Param('id', ParseUUIDPipe) id: string, @Param('quoteId', ParseUUIDPipe) quoteId: string, @Body() body: SelectQuoteBody, @CurrentPrincipal() principal: Principal) {
    return this.quotes.select(id, quoteId, body ?? {}, principal);
  }

  @Delete(':id/quotes/:quoteId')
  @HttpCode(204)
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_QUOTE_REMOVE)
  @ApiOperation({ summary: 'Remove a quote from a draft purchase' })
  removeQuote(@Param('id', ParseUUIDPipe) id: string, @Param('quoteId', ParseUUIDPipe) quoteId: string, @Body() body: RemoveQuoteBody, @CurrentPrincipal() principal: Principal) {
    return this.quotes.remove(id, quoteId, principal, body?.reason);
  }
}

@ApiTags('purchase orders')
@ApiCookieAuth()
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly orders: PurchaseOrdersService) {}

  @Get()
  @Authenticated()
  @ApiOperation({ summary: 'List purchase orders in the caller’s scope or approval history' })
  list(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.orders.list(query, principal);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'Read a purchase order and its lines and receipts' })
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.orders.get(id, principal);
  }

  @Patch(':id')
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_ORDER_UPDATE)
  @ApiOperation({ summary: 'Set the agreed prices and delivery date on a draft order' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: ChangeOrderBody, @Headers('if-match') version: string | undefined, @CurrentPrincipal() principal: Principal) {
    return this.orders.update(id, body, principal, parseIfMatch(version));
  }

  @Post(':id/issue')
  @HttpCode(200)
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_ORDER_ISSUE)
  @ApiOperation({ summary: 'Issue an approved order or submit it for reapproval when above the price tolerance' })
  async issue(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) response: Response) {
    const order = await this.orders.issue(id, principal);
    if (order.status === 'DRAFT') response.status(202);
    return order;
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(PURCHASE_CREATE)
  @Audited(AuditAction.PURCHASE_ORDER_CANCEL)
  @ApiOperation({ summary: 'Cancel a draft or issued order before the first receipt' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: PurchaseReasonBody, @CurrentPrincipal() principal: Principal) {
    return this.orders.cancel(id, body, principal);
  }

  @Post(':id/short-close')
  @HttpCode(200)
  @RequirePermission(PURCHASE_RECEIVE)
  @Audited(AuditAction.PURCHASE_ORDER_SHORTCLOSE)
  @ApiOperation({ summary: 'Short-close a partially received order or request Finance approval' })
  async shortClose(@Param('id', ParseUUIDPipe) id: string, @Body() body: PurchaseReasonBody, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) response: Response) {
    const order = await this.orders.shortClose(id, body, principal);
    if (order.shortClosePending) response.status(202);
    return order;
  }

  @Get(':id/pdf')
  @Authenticated()
  @ApiOperation({ summary: 'Export a printable purchase order PDF' })
  async pdf(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal, @Res() response: Response) {
    const { filename, data } = await this.orders.pdf(id, principal);
    response.type('application/pdf').attachment(filename).send(data);
  }
}
