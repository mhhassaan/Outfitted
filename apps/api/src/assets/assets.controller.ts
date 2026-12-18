import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { ApiError } from '../common/api-error';
import { Authenticated, Principal, RequirePermission } from '../common/permissions';
import { AssetPerm } from './asset-permissions';
import { flatQuery } from './flat-query';
import { AssignmentsService } from './assignments.service';
import {
  AcknowledgeBody,
  AssetPage,
  AssetResponse,
  AssignBody,
  AssignmentPage,
  AssignmentResponse,
  BulkMoveBody,
  BulkResultResponse,
  BulkStatusBody,
  CreateAssetBody,
  DepreciationQuery,
  ExportAssetsBody,
  DepreciationResponse,
  LabelDataResponse,
  LabelQuery,
  LabelsBody,
  ListAssetsQuery,
  MoveBody,
  ReceiveBody,
  RecordWipeBody,
  ReturnBody,
  StatusBody,
  TimelinePage,
  TimelineQuery,
  TransferBody,
  UpdateAssetBody,
  VoidBody,
} from './assets.dto';
import { AssetsService } from './assets.service';
import { LABEL_SIZES, LabelsService } from './labels.service';
import { assetCsvColumns } from './asset-export';
import { CsvExportService } from '../master/csv/csv-export.service';

const MAX_EXPORT_ROWS = 50_000;

/** `If-Match: 3` or `If-Match: "3"` carry the asset `version` (SRS 5.2.1 Concurrency). */
export function parseIfMatch(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const m = /^(?:W\/)?"?(\d+)"?$/.exec(raw.trim());
  if (!m) throw ApiError.validation([{ field: 'If-Match', message: 'If-Match must be the asset version number' }]);
  return Number(m[1]);
}

@ApiTags('assets')
@ApiCookieAuth()
@Controller('assets')
export class AssetsController {
  constructor(
    private readonly assets: AssetsService,
    private readonly assignments: AssignmentsService,
    private readonly labels: LabelsService,
    private readonly csv: CsvExportService,
  ) {}

  @Get()
  @RequirePermission(AssetPerm.READ)
  @ApiOperation({ summary: 'List assets inside the caller scope with search, sort and filters; cost fields are null without assets.cost.read' })
  @ApiOkResponse({ type: AssetPage })
  @ApiErrorResponses(400, 401, 403)
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'sort', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  @ApiQuery({ name: 'filter[status]', required: false, description: ListAssetsQuery.name })
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.assets.list(flatQuery(raw), principal);
  }

  @Post()
  @RequirePermission(AssetPerm.CREATE)
  @Audited(AuditAction.ASSET_CREATE)
  @ApiOperation({ summary: 'Register an asset; the tag OFT-<PREFIX>-<5 digits> is issued from the category sequence' })
  @ApiCreatedResponse({ type: AssetResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateAssetBody, @CurrentPrincipal() principal: Principal) {
    return this.assets.create(body, principal);
  }

  @Post('export')
  @HttpCode(200)
  @RequirePermission(AssetPerm.READ)
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export of the current list filter and sort, inside the caller scope (POST, UTF-8 BOM, formula safe); cost columns only with assets.cost.read; at most 50,000 rows' })
  @ApiErrorResponses(400, 401, 403)
  async export(@Body() body: ExportAssetsBody, @CurrentPrincipal() principal: Principal, @Res() res: Response) {
    const { rows, cost } = await this.assets.exportRows(
      flatQuery({
        ...(body.q !== undefined && { q: body.q }),
        ...(body.sort !== undefined && { sort: body.sort }),
        ...(body.filter && { filter: body.filter }),
        ...Object.fromEntries(Object.entries(body.customFields ?? {}).map(([k, v]) => [`customFields[${k}]`, v])),
      }),
      principal,
      MAX_EXPORT_ROWS,
    );
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    await this.csv.respond(res, { entity: 'assets', fileName: 'assets', columns: assetCsvColumns(cost), rows, filters: body });
  }

  @Post('labels')
  @HttpCode(200)
  @RequirePermission(AssetPerm.LABEL)
  @Audited(AuditAction.ASSET_LABEL_PRINT)
  @ApiOperation({ summary: 'Printable PDF of QR labels (A4 3x8 or 50x25 mm roll); counts a print, a reprint needs a reason' })
  @ApiErrorResponses(400, 401, 403, 404)
  async printLabels(@Body() body: LabelsBody, @CurrentPrincipal() principal: Principal, @Res() res: Response) {
    const pdf = await this.labels.print(body, principal);
    this.sendFile(res, pdf, 'application/pdf', 'attachment; filename="asset-labels.pdf"');
  }

  @Post('bulk-move')
  @HttpCode(200)
  @RequirePermission(AssetPerm.ASSIGN)
  @Audited(AuditAction.ASSET_MOVE_BULK)
  @ApiOperation({ summary: 'Move up to 200 unassigned assets (also scan-to-move with a shared correlationId); all or nothing' })
  @ApiOkResponse({ type: BulkResultResponse })
  @ApiErrorResponses(400, 401, 403, 422)
  bulkMove(@Body() body: BulkMoveBody, @CurrentPrincipal() principal: Principal) {
    return this.assets.bulkMove(body, principal);
  }

  @Post('bulk-status')
  @HttpCode(200)
  @RequirePermission(AssetPerm.ASSIGN)
  @Audited(AuditAction.ASSET_STATUS_CHANGE)
  @ApiOperation({ summary: 'Change the status of up to 200 assets through the manual transitions; needs assets.assign and assets.update; all or nothing' })
  @ApiOkResponse({ type: BulkResultResponse })
  @ApiErrorResponses(400, 401, 403, 409, 422)
  bulkStatus(@Body() body: BulkStatusBody, @CurrentPrincipal() principal: Principal) {
    return this.assets.bulkStatus(body, principal);
  }

  @Get('by-tag/:tag')
  @RequirePermission(AssetPerm.READ)
  @ApiOperation({ summary: 'Open an asset from a scanned tag (404 outside the caller scope)' })
  @ApiOkResponse({ type: AssetResponse })
  @ApiErrorResponses(401, 403, 404)
  byTag(@Param('tag') tag: string, @CurrentPrincipal() principal: Principal) {
    return this.assets.getByTag(tag, principal);
  }

  @Get(':id')
  @RequirePermission(AssetPerm.READ)
  @ApiOperation({ summary: 'One asset with live book value and the repair-or-replace indicator' })
  @ApiOkResponse({ type: AssetResponse })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.assets.get(id, principal);
  }

  @Patch(':id')
  @RequirePermission(AssetPerm.UPDATE)
  @Audited(AuditAction.ASSET_UPDATE)
  @ApiOperation({ summary: 'Edit descriptive fields (before and after in the audit log); send If-Match with the version' })
  @ApiOkResponse({ type: AssetResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateAssetBody, @Headers('if-match') ifMatch: string | undefined, @CurrentPrincipal() principal: Principal) {
    return this.assets.update(id, body, principal, parseIfMatch(ifMatch));
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermission(AssetPerm.UPDATE)
  @Audited(AuditAction.ASSET_STATUS_CHANGE)
  @ApiOperation({ summary: 'Mark lost or found, or receive (ORDERED to IN_STOCK); any other change is 409 INVALID_TRANSITION with the allowed targets' })
  @ApiOkResponse({ type: AssetResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  status(@Param('id', ParseUUIDPipe) id: string, @Body() body: StatusBody, @Headers('if-match') ifMatch: string | undefined, @CurrentPrincipal() principal: Principal) {
    return this.assets.changeStatus(id, body, principal, parseIfMatch(ifMatch));
  }

  @Post(':id/receive')
  @HttpCode(200)
  @RequirePermission(AssetPerm.UPDATE)
  @Audited(AuditAction.ASSET_STATUS_CHANGE)
  @ApiOperation({ summary: 'Receive an ORDERED asset into stock, recording who and when (FR-AST-021)' })
  @ApiOkResponse({ type: AssetResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  receive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReceiveBody, @CurrentPrincipal() principal: Principal) {
    return this.assets.receive(id, body, principal);
  }

  @Post(':id/move')
  @HttpCode(200)
  @RequirePermission(AssetPerm.ASSIGN)
  @Audited(AuditAction.ASSET_MOVE)
  @ApiOperation({ summary: 'Move an asset that has no holder to another location' })
  @ApiOkResponse({ type: AssetResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  move(@Param('id', ParseUUIDPipe) id: string, @Body() body: MoveBody, @CurrentPrincipal() principal: Principal) {
    return this.assets.move(id, body, principal);
  }

  @Post(':id/assign')
  @RequirePermission(AssetPerm.ASSIGN)
  @Audited(AuditAction.ASSIGNMENT_CREATE)
  @ApiOperation({ summary: 'Assign an IN_STOCK asset to a user or a location' })
  @ApiCreatedResponse({ type: AssignmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() body: AssignBody, @CurrentPrincipal() principal: Principal) {
    return this.assignments.assign(id, body, principal);
  }

  @Post(':id/transfer')
  @RequirePermission(AssetPerm.ASSIGN)
  @Audited(AuditAction.ASSIGNMENT_TRANSFER)
  @ApiOperation({ summary: 'Transfer an ASSIGNED asset to another person or location in one transaction' })
  @ApiCreatedResponse({ type: AssignmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  transfer(@Param('id', ParseUUIDPipe) id: string, @Body() body: TransferBody, @CurrentPrincipal() principal: Principal) {
    return this.assignments.transfer(id, body, principal);
  }

  @Post(':id/return')
  @HttpCode(200)
  @RequirePermission(AssetPerm.ASSIGN)
  @Audited(AuditAction.ASSIGNMENT_RETURN)
  @ApiOperation({ summary: 'Close the open assignment with the condition seen; damaged goes to IN_REPAIR with a corrective ticket; wipe record required for wipe categories' })
  @ApiOkResponse({ type: AssignmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  returnAsset(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReturnBody, @CurrentPrincipal() principal: Principal) {
    return this.assignments.returnAsset(id, body, principal);
  }

  @Post(':id/acknowledge')
  @HttpCode(200)
  @RequirePermission(AssetPerm.READ)
  @Audited(AuditAction.ASSET_UPDATE)
  @ApiOperation({ summary: 'The holder confirms receipt and the condition seen' })
  @ApiOkResponse({ type: AssignmentResponse })
  @ApiErrorResponses(401, 403, 409)
  acknowledge(@Param('id', ParseUUIDPipe) id: string, @Body() body: AcknowledgeBody, @CurrentPrincipal() principal: Principal) {
    return this.assignments.acknowledge(id, body, principal);
  }

  @Get(':id/history')
  @RequirePermission(AssetPerm.READ)
  @ApiOperation({ summary: 'Combined timeline: history, assignments, transfers, loans, tickets and audit scans' })
  @ApiOkResponse({ type: TimelinePage })
  @ApiErrorResponses(400, 401, 403, 404)
  @ApiQuery({ name: 'filter[type]', required: false, description: TimelineQuery.name })
  history(@Param('id', ParseUUIDPipe) id: string, @Query() raw: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.assets.timeline(id, flatQuery(raw), principal);
  }

  @Get(':id/assignments')
  @RequirePermission(AssetPerm.READ)
  @ApiOperation({ summary: 'Assignments of one asset, newest first' })
  @ApiOkResponse({ type: AssignmentPage })
  @ApiErrorResponses(401, 403, 404)
  assignmentsOf(@Param('id', ParseUUIDPipe) id: string, @Query() q: { page?: string; pageSize?: string }, @CurrentPrincipal() principal: Principal) {
    return this.assignments.listForAsset(id, q, principal);
  }

  @Get(':id/depreciation')
  @RequirePermission(AssetPerm.COST_READ, AssetPerm.REPORTS_FINANCE)
  @ApiOperation({ summary: 'Straight-line depreciation as of a date, with the month by month schedule on request' })
  @ApiOkResponse({ type: DepreciationResponse })
  @ApiErrorResponses(400, 401, 403, 404)
  depreciation(@Param('id', ParseUUIDPipe) id: string, @Query() q: DepreciationQuery, @CurrentPrincipal() principal: Principal) {
    return this.assets.depreciation(id, q.asOf, q.schedule === 'true', principal);
  }

  @Get(':id/label')
  @RequirePermission(AssetPerm.LABEL)
  @ApiOperation({ summary: 'One label as PDF or PNG, or its data as JSON (QR as a data URL); does not count as a print' })
  @ApiOkResponse({ type: LabelDataResponse })
  @ApiErrorResponses(401, 403, 404)
  async label(@Param('id', ParseUUIDPipe) id: string, @Query() q: LabelQuery, @Res() res: Response) {
    const format = q.format ?? 'pdf';
    if (format === 'json') {
      res.status(200).json(await this.labels.data(id));
    } else if (format === 'png') {
      this.sendFile(res, await this.labels.png(id), 'image/png', 'inline; filename="label.png"');
    } else {
      this.sendFile(res, await this.labels.singlePdf(id, (q.size ?? '50x25') as keyof typeof LABEL_SIZES), 'application/pdf', 'inline; filename="label.pdf"');
    }
  }

  /** Files are written straight to the response: the global JSON serializer must not see a stream. */
  private sendFile(res: Response, body: Buffer, type: string, disposition: string): void {
    res
      .status(200)
      .set({ 'Content-Type': type, 'Content-Disposition': disposition, 'Content-Length': String(body.length), 'Cache-Control': 'no-store' })
      .end(body);
  }
}

@ApiTags('assignments')
@ApiCookieAuth()
@Controller()
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  @Post('assignments/:id/void')
  @HttpCode(200)
  @RequirePermission(AssetPerm.ASSIGN)
  @Audited(AuditAction.ASSIGNMENT_VOID)
  @ApiOperation({ summary: 'Void a wrong assignment (before acknowledgement or inside assignment.voidWindowHours)' })
  @ApiOkResponse({ type: AssignmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  void(@Param('id', ParseUUIDPipe) id: string, @Body() body: VoidBody, @CurrentPrincipal() principal: Principal) {
    return this.assignments.void(id, body.reason, principal);
  }

  @Post('assignments/:id/wipe')
  @HttpCode(200)
  @RequirePermission(AssetPerm.ASSIGN)
  @Audited(AuditAction.ASSET_UPDATE)
  @ApiOperation({ summary: 'Record the data wipe of a returned device afterwards (method, who, when); lifts the re-assignment block' })
  @ApiOkResponse({ type: AssignmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  wipe(@Param('id', ParseUUIDPipe) id: string, @Body() body: RecordWipeBody, @CurrentPrincipal() principal: Principal) {
    return this.assignments.recordWipe(id, body, principal);
  }

  @Get('my/items')
  @Authenticated()
  @ApiOperation({ summary: 'Everything the signed-in user holds now (hardware; loans and license seats follow in their phases)' })
  @ApiErrorResponses(401)
  myItems(@CurrentPrincipal() principal: Principal) {
    return this.assignments.myItems(principal);
  }
}
