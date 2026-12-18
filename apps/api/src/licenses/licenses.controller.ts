import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { ApiError } from '../common/api-error';
import { Authenticated, Principal, RequirePermission } from '../common/permissions';
import { flatQuery } from '../assets/flat-query';
import { CsvExportService } from '../master/csv/csv-export.service';
import { PrismaService } from '../prisma/prisma.service';
import { licenseCsvColumns } from './license-export';
import { LicPerm } from './license-permissions';
import { LicenseReclaimService } from './license-reclaim.service';
import { LicenseRenewalsService } from './license-renewals.service';
import { LicenseSeatsService } from './license-seats.service';
import { LicensesService } from './licenses.service';
import {
  AssignSeatBody,
  BulkReclaimNoticeBody,
  CancelRenewalBody,
  ConfirmAccessBody,
  CreateLicenseBody,
  ExportLicensesBody,
  ReasonBody,
  ReclaimNoticeBody,
  ReclaimReplyBody,
  RenewBody,
  RevokeSeatBody,
  SeatLastUsedBody,
  UpdateLicenseBody,
} from './licenses.dto';

const MAX_EXPORT_ROWS = 50_000;
const docs =
  (...filters: string[]) =>
  (target: object, key: string | symbol, d: PropertyDescriptor) => {
    for (const n of ['page', 'pageSize', 'sort', 'q']) ApiQuery({ name: n, required: false })(target, key, d);
    for (const f of filters) ApiQuery({ name: `filter[${f}]`, required: false })(target, key, d);
  };

function parseIfMatch(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw.replace(/^W\//, '').replace(/"/g, ''));
  if (!Number.isInteger(n)) throw ApiError.validation([{ field: 'If-Match', message: 'If-Match must be the record version' }]);
  return n;
}

@ApiTags('licenses')
@ApiCookieAuth()
@Controller('licenses')
export class LicensesController {
  constructor(
    private readonly licenses: LicensesService,
    private readonly seats: LicenseSeatsService,
    private readonly renewals: LicenseRenewalsService,
    private readonly reclaim: LicenseReclaimService,
    private readonly csv: CsvExportService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @RequirePermission(LicPerm.READ)
  @docs('vendorId', 'licenseType', 'categoryId', 'ownerId', 'status', 'renewalBefore', 'hasFreeSeats', 'hasReclaimCandidates', 'autoRenew', 'archived')
  @ApiOperation({ summary: 'Licenses with seats bought and assigned, renewal date and cost (cost only with assets.cost.read, reports.finance, licenses.manage or licenses.renew)' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    return this.licenses.list(flatQuery(raw), p);
  }

  @Post('export')
  @HttpCode(200)
  @RequirePermission(LicPerm.READ)
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export of the current list filter and sort, inside the caller scope (POST, UTF-8 BOM, formula safe, at most 50,000 rows)' })
  @ApiErrorResponses(400, 401, 403)
  async export(@Body() body: ExportLicensesBody, @CurrentPrincipal() p: Principal, @Res() res: Response) {
    const { rows, cost } = await this.licenses.exportRows(
      flatQuery({ ...(body.q !== undefined && { q: body.q }), ...(body.sort !== undefined && { sort: body.sort }), ...(body.filter && { filter: body.filter }) }),
      p,
      MAX_EXPORT_ROWS,
    );
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    await this.csv.respond(res, { entity: 'licenses', fileName: 'licenses', columns: licenseCsvColumns(cost), rows, filters: body });
  }

  @Get('reclaim-candidates')
  @RequirePermission(LicPerm.ASSIGN)
  @docs('licenseId', 'days', 'noticeStatus')
  @ApiOperation({ summary: 'Seats not used for the reclaim period (Setting license.reclaimDays) and seats held by inactive users, with the notice status (FR-LIC-024)' })
  @ApiErrorResponses(400, 401, 403)
  candidates(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    return this.reclaim.candidates(flatQuery(raw), p);
  }

  @Post('reclaim-notices')
  @HttpCode(200)
  @RequirePermission(LicPerm.ASSIGN)
  @Audited(AuditAction.LICENSE_SEAT_RECLAIM_NOTICE)
  @ApiOperation({ summary: 'Send reclaim notices for a selection of seats (at most 200); each seat answers on its own' })
  @ApiErrorResponses(400, 401, 403)
  bulkNotice(@Body() body: BulkReclaimNoticeBody, @CurrentPrincipal() p: Principal) {
    return this.reclaim.sendNotices(body.seatIds, body.note, p);
  }

  @Post()
  @RequirePermission(LicPerm.MANAGE)
  @Audited(AuditAction.LICENSE_CREATE)
  @ApiOperation({ summary: 'Create a license; a USD license copies the company rate (Setting fx.usdToPkr) unless one is given' })
  @ApiCreatedResponse({ description: 'The license' })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateLicenseBody, @CurrentPrincipal() p: Principal) {
    return this.licenses.create(body, p);
  }

  @Get('catalogue')
  @RequirePermission('requests.create', 'requests.create.onbehalf')
  @ApiOperation({ summary: 'Licenses a requester can ask for (active, no cost fields); q, page, pageSize. For the new request form.' })
  @ApiErrorResponses(400, 401, 403)
  catalogue(@Query() raw: Record<string, unknown>) {
    return this.licenses.catalogue({ q: typeof raw.q === 'string' ? raw.q : undefined, page: raw.page, pageSize: raw.pageSize });
  }

  @Get(':id')
  @RequirePermission(LicPerm.READ)
  @ApiOperation({ summary: 'One license with seats summary, pending renewal and reclaim candidate count' })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.licenses.get(id, p);
  }

  @Get(':id/history')
  @RequirePermission(LicPerm.READ)
  @docs()
  @ApiOperation({ summary: 'Audit history of the license, its seats and its renewals, newest first (needs audit.read)' })
  @ApiErrorResponses(401, 403, 404)
  history(@Param('id', ParseUUIDPipe) id: string, @Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    return this.licenses.history(id, flatQuery(raw), p);
  }

  @Patch(':id')
  @RequirePermission(LicPerm.MANAGE)
  @Audited(AuditAction.LICENSE_UPDATE)
  @ApiOperation({ summary: 'Edit a license; seats bought cannot go below seats assigned (409 CONFLICT); send If-Match with the version' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateLicenseBody, @Headers('if-match') ifMatch: string | undefined, @CurrentPrincipal() p: Principal) {
    return this.licenses.update(id, body, p, parseIfMatch(ifMatch));
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission(LicPerm.MANAGE)
  @Audited(AuditAction.LICENSE_ARCHIVE)
  @ApiOperation({ summary: 'Archive a license that has no open seat and no pending renewal (reason required)' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  archive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonBody, @CurrentPrincipal() p: Principal) {
    return this.licenses.archive(id, body.reason, p);
  }

  // ---- seats -----------------------------------------------------------------------------------------------------------

  @Get(':id/seats')
  @RequirePermission(LicPerm.READ)
  @docs('active', 'userId')
  @ApiOperation({ summary: 'Seats of a license, open first; OWN and TEAM scope see the seats of their own people only' })
  @ApiErrorResponses(400, 401, 403, 404)
  listSeats(@Param('id', ParseUUIDPipe) id: string, @Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    return this.seats.list(id, flatQuery(raw), p);
  }

  @Post(':id/seats')
  @RequirePermission(LicPerm.ASSIGN)
  @Audited(AuditAction.LICENSE_SEAT_ASSIGN)
  @ApiOperation({ summary: 'Assign a seat to a person (or a team for SERVER and PER_ACCOUNT). Row lock on the license; 409 NO_FREE_SEAT offers a purchase request' })
  @ApiCreatedResponse({ description: 'The seat' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() body: AssignSeatBody, @CurrentPrincipal() p: Principal) {
    return this.seats.assignSeat(id, body, p);
  }

  @Post(':id/usage-import')
  @HttpCode(200)
  @RequirePermission(LicPerm.ASSIGN)
  @Audited(AuditAction.LICENSE_SEAT_LASTUSED)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' }, dryRun: { type: 'string', enum: ['true', 'false'] } } } })
  @ApiOperation({ summary: 'Update seat last-used dates from a CSV (email,lastUsedAt). dryRun=true only reports matched and unmatched rows' })
  @ApiErrorResponses(400, 401, 403, 404, 413)
  usageImport(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @Body('dryRun') dryRun: string | undefined, @CurrentPrincipal() p: Principal) {
    return this.seats.importUsage(id, file, dryRun !== 'false', p);
  }

  // ---- renewals -----------------------------------------------------------------------------------------------------------

  @Post(':id/renew')
  @RequirePermission(LicPerm.RENEW)
  @Audited(AuditAction.LICENSE_RENEW)
  @ApiOperation({ summary: 'Record a renewal. Under the approval amount it is applied (201); at or above it the renewal is PENDING_APPROVAL with a LICENSE_RENEWAL chain (202)' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async renew(@Param('id', ParseUUIDPipe) id: string, @Body() body: RenewBody, @CurrentPrincipal() p: Principal, @Res({ passthrough: true }) res: Response) {
    const r = await this.renewals.renew(id, body, p);
    if (r.pending) res.status(202);
    const approvals = r.pending
      ? await this.prisma.client.approval.findMany({
          where: { subjectType: 'LICENSE_RENEWAL', subjectId: r.renewal.id },
          orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }],
          select: { id: true, stepOrder: true, status: true, approver: { select: { id: true, name: true } } },
        })
      : [];
    return { license: await this.licenses.get(id, p), renewal: r.renewal, approvals };
  }

  @Get(':id/renewals')
  @RequirePermission(LicPerm.READ)
  @docs('status')
  @ApiOperation({ summary: 'Renewal history of a license (the previous terms are kept)' })
  @ApiErrorResponses(400, 401, 403, 404)
  async listRenewals(@Param('id', ParseUUIDPipe) id: string, @Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    await this.licenses.scoped(id, p);
    return this.renewals.list(flatQuery(raw), p, id);
  }
}

@ApiTags('licenses')
@ApiCookieAuth()
@Controller('license-seats')
export class LicenseSeatsController {
  constructor(
    private readonly seats: LicenseSeatsService,
    private readonly reclaim: LicenseReclaimService,
  ) {}

  @Post(':id/revoke')
  @HttpCode(200)
  @RequirePermission(LicPerm.ASSIGN)
  @Audited(AuditAction.LICENSE_SEAT_REVOKE)
  @ApiOperation({ summary: 'Revoke a seat (reason required); the seat is free again. 409 CONFLICT when already revoked' })
  @ApiOkResponse({ description: 'The seat with revokedAt' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  revoke(@Param('id', ParseUUIDPipe) id: string, @Body() body: RevokeSeatBody, @CurrentPrincipal() p: Principal) {
    return this.seats.revokeSeat(id, body, p);
  }

  @Post(':id/confirm-access')
  @HttpCode(200)
  @RequirePermission(LicPerm.ASSIGN)
  @Audited(AuditAction.LICENSE_SEAT_ASSIGN)
  @ApiOperation({ summary: 'Tick "granted in vendor console" (GRANTED) or "removed in vendor console" (REVOKED, after the seat is revoked)' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  confirm(@Param('id', ParseUUIDPipe) id: string, @Body() body: ConfirmAccessBody, @CurrentPrincipal() p: Principal) {
    return this.seats.confirmAccess(id, body.confirmedAction, p);
  }

  @Patch(':id')
  @RequirePermission(LicPerm.ASSIGN)
  @Audited(AuditAction.LICENSE_SEAT_LASTUSED)
  @ApiOperation({ summary: 'Set when the seat was last used (FR-LIC-023)' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  lastUsed(@Param('id', ParseUUIDPipe) id: string, @Body() body: SeatLastUsedBody, @CurrentPrincipal() p: Principal) {
    return this.seats.setLastUsed(id, body.lastUsedAt, p);
  }

  @Post(':id/reclaim-notice')
  @HttpCode(200)
  @RequirePermission(LicPerm.ASSIGN)
  @Audited(AuditAction.LICENSE_SEAT_RECLAIM_NOTICE)
  @ApiOperation({ summary: 'Send SEAT_RECLAIM_NOTICE to the holder and the line manager. 409 CONFLICT while a notice is open' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  notice(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReclaimNoticeBody, @CurrentPrincipal() p: Principal) {
    return this.reclaim.sendNotice(id, body.note, p);
  }

  @Post(':id/reclaim-reply')
  @HttpCode(200)
  @Authenticated()
  @Audited(AuditAction.LICENSE_SEAT_RECLAIM_REPLY)
  @ApiOperation({ summary: 'The holder or the holder\'s line manager answers "I still need it": the usage date is reset and the notice closed' })
  @ApiErrorResponses(400, 401, 404, 409)
  reply(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReclaimReplyBody, @CurrentPrincipal() p: Principal) {
    return this.reclaim.reply(id, body.note, p);
  }
}

@ApiTags('licenses')
@ApiCookieAuth()
@Controller('license-renewals')
export class LicenseRenewalsController {
  constructor(private readonly renewals: LicenseRenewalsService) {}

  @Get()
  @RequirePermission(LicPerm.RENEW, LicPerm.READ)
  @docs('status', 'licenseId', 'needsReview')
  @ApiOperation({ summary: 'Renewals across licenses, for example the ones waiting for approval or the automatic ones to review' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    return this.renewals.list(flatQuery(raw), p);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(LicPerm.RENEW)
  @Audited(AuditAction.LICENSE_RENEW)
  @ApiOperation({ summary: 'The requester withdraws a renewal that waits for approval (reason required)' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: CancelRenewalBody, @CurrentPrincipal() p: Principal) {
    return this.renewals.cancel(id, body.reason, p);
  }

  @Post(':id/review')
  @HttpCode(200)
  @RequirePermission(LicPerm.RENEW)
  @Audited(AuditAction.LICENSE_RENEW_AUTO)
  @ApiOperation({ summary: 'Confirm that an automatic renewal was reviewed (Finance or IT)' })
  @ApiErrorResponses(401, 403, 404, 409)
  review(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.renewals.review(id, p);
  }
}
