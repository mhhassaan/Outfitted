import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { ApiError } from '../common/api-error';
import { Principal, RequirePermission } from '../common/permissions';
import { flatQuery } from '../assets/flat-query';
import { CsvExportService } from '../master/csv/csv-export.service';
import { StockAdjustmentsService } from './stock-adjustments.service';
import { StockCountsService } from './stock-counts.service';
import { StockIssueService } from './stock-issue.service';
import { StockLocationsService } from './stock-locations.service';
import { MOVEMENT_CSV_COLUMNS, StockQueryService } from './stock-query.service';
import { PURCHASE_RECEIVE } from '../purchases/purchase-access.service';
import { StockPerm } from './stock-permissions';
import {
  BulkIssueBody,
  CancelAdjustmentBody,
  CreateAdjustmentBody,
  CreateCountBody,
  CreateStockLocationBody,
  DecisionBody,
  ExportMovementsBody,
  IssueBody,
  PutCountLinesBody,
  ReceiveBody,
  ReverseBody,
  TransferBody,
  UpdateStockLocationBody,
} from './stock.dto';

const MAX_EXPORT_ROWS = 50_000;
const listQueryDocs = (...filters: string[]) => [
  ApiQuery({ name: 'page', required: false }),
  ApiQuery({ name: 'pageSize', required: false }),
  ApiQuery({ name: 'sort', required: false }),
  ...filters.map((f) => ApiQuery({ name: `filter[${f}]`, required: false })),
];
const docs =
  (...filters: string[]) =>
  (target: object, key: string | symbol, d: PropertyDescriptor) =>
    listQueryDocs(...filters).forEach((f) => f(target, key, d));

@ApiTags('stock')
@ApiCookieAuth()
@Controller('stock-locations')
export class StockLocationsController {
  constructor(private readonly locations: StockLocationsService) {}

  @Get()
  @RequirePermission(StockPerm.READ)
  @docs('kind', 'floor', 'archived')
  @ApiOperation({ summary: 'Stock locations (stores and floor pantries), filter by kind and floor' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() raw: Record<string, unknown>) {
    return this.locations.list(flatQuery(raw));
  }

  @Post()
  @RequirePermission(StockPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Create a stock location linked to a location, with a responsible person or name' })
  @ApiCreatedResponse({ description: 'The stock location' })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateStockLocationBody) {
    return this.locations.create(body);
  }

  @Patch(':id')
  @RequirePermission(StockPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Rename, relink, change the responsible person or archive (with a reason, only when empty)' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateStockLocationBody) {
    return this.locations.update(id, body);
  }
}

@ApiTags('stock')
@ApiCookieAuth()
@Controller('stock')
export class StockController {
  constructor(
    private readonly query: StockQueryService,
    private readonly issue: StockIssueService,
    private readonly adjustments: StockAdjustmentsService,
    private readonly counts: StockCountsService,
    private readonly csv: CsvExportService,
  ) {}

  // ---- reads ---------------------------------------------------------------------------------------------------------

  @Get('levels')
  @RequirePermission(StockPerm.READ)
  @docs('stockLocationId', 'itemModelId', 'categoryId', 'belowReorder', 'kind')
  @ApiOperation({ summary: 'Stock by item model and location: quantity, effective reorder point, last movement, value at the weighted average cost' })
  @ApiErrorResponses(400, 401, 403)
  levels(@Query() raw: Record<string, unknown>) {
    return this.query.levels(flatQuery(raw));
  }

  @Get('movements')
  @RequirePermission(StockPerm.READ)
  @docs('type', 'itemModelId', 'stockLocationId', 'actorId', 'floor', 'from', 'to', 'requestId')
  @ApiOperation({ summary: 'The ledger: movements with filters by type, item, location, floor, actor and date (Asia/Karachi days)' })
  @ApiErrorResponses(400, 401, 403)
  movements(@Query() raw: Record<string, unknown>) {
    return this.query.movements(flatQuery(raw));
  }

  @Post('movements/export')
  @HttpCode(200)
  @RequirePermission(StockPerm.READ)
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export of the movements list filter (POST, UTF-8 BOM, formula safe, at most 50,000 rows)' })
  @ApiErrorResponses(400, 401, 403)
  async exportMovements(@Body() body: ExportMovementsBody, @Res() res: Response) {
    const rows = await this.query.movementRows(flatQuery({ ...(body.sort && { sort: body.sort }), ...(body.filter && { filter: body.filter }) }), MAX_EXPORT_ROWS);
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    await this.csv.respond(res, { entity: 'stock-movements', fileName: 'stock-movements', columns: MOVEMENT_CSV_COLUMNS, rows, filters: body });
  }

  // ---- ledger writes -------------------------------------------------------------------------------------------------

  @Post('receive')
  @RequirePermission(PURCHASE_RECEIVE)
  @Audited(AuditAction.STOCK_RECEIVE)
  @ApiOperation({ summary: 'Receive stock into a location; PACK quantities are multiplied by the pack size and the cost per piece is the pack cost divided by it' })
  @ApiCreatedResponse({ description: 'RECEIVE movements' })
  @ApiErrorResponses(400, 401, 403)
  receive(@Body() body: ReceiveBody, @CurrentPrincipal() principal: Principal) {
    return this.issue.receive(body, principal);
  }

  @Post('issue')
  @RequirePermission(StockPerm.ISSUE)
  @Audited(AuditAction.STOCK_ISSUE)
  @ApiOperation({ summary: 'Issue stock to a person; refused with 409 INSUFFICIENT_STOCK when the level does not cover it' })
  @ApiCreatedResponse({ description: 'The ISSUE movement' })
  @ApiErrorResponses(400, 401, 403, 409)
  issueStock(@Body() body: IssueBody, @CurrentPrincipal() principal: Principal) {
    return this.issue.issue(body, principal);
  }

  @Post('bulk-issue')
  @RequirePermission(StockPerm.ISSUE)
  @Audited(AuditAction.STOCK_BULK_ISSUE)
  @ApiOperation({ summary: 'Bulk issue from the store to a floor pantry: BULK_ISSUE at the store paired through counterpartId with TRANSFER_IN at the pantry' })
  @ApiCreatedResponse({ description: 'Movements, store leg then pantry leg per line' })
  @ApiErrorResponses(400, 401, 403, 409)
  bulkIssue(@Body() body: BulkIssueBody, @CurrentPrincipal() principal: Principal) {
    return this.issue.bulkIssue(body, principal);
  }

  @Post('transfer')
  @RequirePermission(StockPerm.ISSUE)
  @Audited(AuditAction.STOCK_TRANSFER)
  @ApiOperation({ summary: 'Transfer between locations (TRANSFER_OUT and TRANSFER_IN); a pantry to store transfer is a return (TRANSFER_OUT and RETURN)' })
  @ApiCreatedResponse({ description: 'Movements, out leg then in leg per line' })
  @ApiErrorResponses(400, 401, 403, 409)
  transfer(@Body() body: TransferBody, @CurrentPrincipal() principal: Principal) {
    return this.issue.transfer(body, principal);
  }

  // ---- adjustments and reversal -------------------------------------------------------------------------------------

  @Get('adjustments')
  @RequirePermission(StockPerm.ADJUST, StockPerm.APPROVE)
  @docs('status', 'stockLocationId', 'itemModelId', 'reasonCode')
  @ApiOperation({ summary: 'Stock adjustments with their approval status' })
  @ApiErrorResponses(400, 401, 403)
  listAdjustments(@Query() raw: Record<string, unknown>) {
    return this.adjustments.list(flatQuery(raw));
  }

  @Get('adjustments/:id')
  @RequirePermission(StockPerm.ADJUST, StockPerm.APPROVE)
  @ApiOperation({ summary: 'One adjustment with its attachments and whether an approval chain exists' })
  @ApiErrorResponses(401, 403, 404)
  getAdjustment(@Param('id', ParseUUIDPipe) id: string) {
    return this.adjustments.get(id);
  }

  @Post('adjustments')
  @RequirePermission(StockPerm.ADJUST)
  @Audited(AuditAction.STOCK_ADJUST_REQUEST)
  @ApiOperation({ summary: 'Adjust stock with a reason code. APPLIED at once under both limits, otherwise PENDING_APPROVAL and no movement yet' })
  @ApiCreatedResponse({ description: 'The StockAdjustment' })
  @ApiErrorResponses(400, 401, 403, 409, 422)
  createAdjustment(@Body() body: CreateAdjustmentBody, @CurrentPrincipal() principal: Principal) {
    return this.adjustments.create(body, principal);
  }

  @Post('adjustments/:id/decision')
  @HttpCode(200)
  @RequirePermission(StockPerm.APPROVE)
  @Audited(AuditAction.STOCK_ADJUST_APPLY)
  @ApiOperation({ summary: 'Approve (movement written, level re-checked) or reject a pending adjustment; with a saved chain it decides the current step' })
  @ApiOkResponse({ description: 'The StockAdjustment' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() body: DecisionBody, @CurrentPrincipal() principal: Principal) {
    return this.adjustments.decide(id, body, principal);
  }

  @Post('adjustments/:id/cancel')
  @HttpCode(200)
  @RequirePermission(StockPerm.ADJUST)
  @Audited(AuditAction.STOCK_ADJUST_REJECT)
  @ApiOperation({ summary: 'The requester withdraws a pending adjustment' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cancelAdjustment(@Param('id', ParseUUIDPipe) id: string, @Body() body: CancelAdjustmentBody, @CurrentPrincipal() principal: Principal) {
    return this.adjustments.cancel(id, body, principal);
  }

  @Post('movements/:id/reverse')
  @RequirePermission(StockPerm.ADJUST)
  @Audited(AuditAction.STOCK_REVERSE)
  @ApiOperation({ summary: 'Reverse a wrong movement once, within stock.reverseWindowDays, with an opposite linked ADJUST (approval above the limits)' })
  @ApiCreatedResponse({ description: 'The reversing StockAdjustment' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  reverse(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReverseBody, @CurrentPrincipal() principal: Principal) {
    return this.adjustments.reverse(id, body, principal);
  }

  // ---- counts --------------------------------------------------------------------------------------------------------

  @Get('counts')
  @RequirePermission(StockPerm.COUNT)
  @docs('stockLocationId', 'month', 'status')
  @ApiOperation({ summary: 'Stock counts by location, month and status' })
  @ApiErrorResponses(400, 401, 403)
  listCounts(@Query() raw: Record<string, unknown>) {
    return this.counts.list(flatQuery(raw));
  }

  @Post('counts')
  @RequirePermission(StockPerm.COUNT)
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Open a count for a location and month; lines are prefilled with the expected quantities (frozen)' })
  @ApiCreatedResponse({ description: 'The StockCount with lines' })
  @ApiErrorResponses(400, 401, 403, 409)
  createCount(@Body() body: CreateCountBody, @CurrentPrincipal() principal: Principal) {
    return this.counts.create(body, principal);
  }

  @Get('counts/:id')
  @RequirePermission(StockPerm.COUNT)
  @ApiOperation({ summary: 'A count with lines, variance and the movements made since it started' })
  @ApiErrorResponses(401, 403, 404)
  getCount(@Param('id', ParseUUIDPipe) id: string) {
    return this.counts.get(id);
  }

  @Put('counts/:id/lines')
  @RequirePermission(StockPerm.COUNT)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Record counted quantities while the count is open' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  putLines(@Param('id', ParseUUIDPipe) id: string, @Body() body: PutCountLinesBody) {
    return this.counts.putLines(id, body);
  }

  @Post('counts/:id/submit')
  @HttpCode(200)
  @RequirePermission(StockPerm.COUNT)
  @Audited(AuditAction.STOCKCOUNT_SUBMIT)
  @ApiOperation({ summary: 'Submit: one COUNT_CORRECTION adjustment per non-zero variance; the count is APPLIED when all are applied' })
  @ApiErrorResponses(401, 403, 404, 409, 422)
  submitCount(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.counts.submit(id, principal);
  }
}
