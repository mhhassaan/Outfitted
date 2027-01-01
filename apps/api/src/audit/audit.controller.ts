import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiError } from '../common/api-error';
import { toCsv } from '../master/csv/csv';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction } from './audit-actions';
import { AuditQueryService } from './audit-query.service';
import { AuditVerifier } from './audit-verifier';
import { AuditService } from './audit.service';
import { AuditViewsService } from './audit-views.service';
import { CustodyQuery, EntityHistoryQuery, ExportAuditLogsBody, ListAuditLogsQuery, UserActivityQuery, VerifyChainBody } from './audit.dto';
import { Audited } from './audited.decorator';

const EXPORT_MAX_ROWS = 50_000;

type Req_ = Request & { principal?: Principal };

@ApiTags('audit')
@ApiCookieAuth()
@Controller('audit')
export class AuditController {
  constructor(
    private readonly query: AuditQueryService,
    private readonly verifier: AuditVerifier,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
    private readonly views: AuditViewsService,
  ) {}

  @Get('logs')
  @RequirePermission(Perm.AUDIT_READ, Perm.AUDIT_READ_FINANCIAL)
  @ApiOperation({ summary: 'Search the audit log (FR-AUD-007, FR-AUD-023). Writes an audit.view row.' })
  async list(@Query() q: ListAuditLogsQuery, @Req() req: Req_) {
    const all = !!req.principal?.permissions.has(Perm.AUDIT_READ);
    return this.prisma.runInTx(async () => {
      const page = await this.query.list(q, { all });
      // One audit.view row per search, written in the same transaction (FR-AUD-030).
      await this.audit.record({
        action: AuditAction.AUDIT_VIEW,
        entityType: 'audit_log',
        after: { filters: stripUndefined({ ...q }), rowCount: page.items.length, total: page.total },
      });
      if (!all) page.items.forEach((r) => ((r.ip = null), (r.requestId = null), (r.userAgent = null)));
      return page;
    });
  }

  @Post('logs/export')
  @HttpCode(200)
  @RequirePermission(Perm.AUDIT_EXPORT)
  @Audited(AuditAction.AUDIT_EXPORT)
  @ApiOperation({ summary: 'CSV export of a filtered audit view with a written reason (FR-AUD-011). Writes an audit.export row with the filters, the reason and the row count. At most 50,000 rows.' })
  async exportLogs(@Body() body: ExportAuditLogsBody, @Req() req: Req_, @Res() res: Response) {
    const { reason, ...filters } = body;
    const all = !!req.principal?.permissions.has(Perm.AUDIT_READ);
    const rows = await this.query.exportRows(filters, { all }, EXPORT_MAX_ROWS);
    if (rows.length > EXPORT_MAX_ROWS)
      throw ApiError.validation([{ field: 'filters', message: `The view has more than ${EXPORT_MAX_ROWS} rows. Narrow the filters (dates, action or entity) and export again.` }]);
    const fileName = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    await this.prisma.runInTx(() =>
      this.audit.record({
        action: AuditAction.AUDIT_EXPORT,
        entityType: 'audit_log',
        reason,
        after: { fileName, filters: stripUndefined({ ...filters }), rowCount: rows.length },
      }),
    );
    const json = (v: unknown) => (v === null || v === undefined ? '' : JSON.stringify(v));
    const csv = toCsv(
      [
        { header: 'sequence', value: (r) => r.sequence },
        { header: 'time_utc', value: (r) => r.createdAt },
        { header: 'actor', value: (r) => r.actorName },
        { header: 'actor_type', value: (r) => r.actorType },
        { header: 'job', value: (r) => r.jobName ?? '' },
        { header: 'on_behalf_of', value: (r) => r.onBehalfOfId ?? '' },
        { header: 'action', value: (r) => r.action },
        { header: 'outcome', value: (r) => r.outcome },
        { header: 'entity_type', value: (r) => r.entityType },
        { header: 'entity_id', value: (r) => r.entityId ?? '' },
        { header: 'reason', value: (r) => r.reason ?? '' },
        { header: 'correlation_id', value: (r) => r.correlationId },
        { header: 'session_id', value: (r) => r.sessionId ?? '' },
        { header: 'before', value: (r) => json(r.before) },
        { header: 'after', value: (r) => json(r.after) },
        { header: 'ip', value: (r) => (all ? (r.ip ?? '') : '') },
        { header: 'request_id', value: (r) => (all ? (r.requestId ?? '') : '') },
        { header: 'row_hash', value: (r) => r.rowHash },
      ],
      rows,
      { bom: true },
    );
    res
      .status(200)
      .set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${fileName}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' })
      .send(Buffer.from(csv, 'utf8'));
  }

  @Get('users/:id/activity')
  @RequirePermission(Perm.AUDIT_READ)
  @ApiOperation({ summary: 'Everything one user did or was done on their behalf, with their sessions (FR-AUD-023). Writes an audit.view row.' })
  userActivity(@Param('id', ParseUUIDPipe) id: string, @Query() q: UserActivityQuery) {
    return this.prisma.runInTx(async () => {
      const page = await this.views.userActivity(id, q);
      await this.audit.record({
        action: AuditAction.AUDIT_VIEW,
        entityType: 'audit_log',
        after: { view: 'user_activity', userId: id, filters: stripUndefined({ ...q }), rowCount: page.items.length, total: page.total },
      });
      return page;
    });
  }

  @Get('entities/:type/:id')
  @RequirePermission(Perm.AUDIT_READ, Perm.AUDIT_READ_FINANCIAL)
  @ApiOperation({ summary: 'History of one record, oldest first, with before and after and its denied attempts (FR-AUD-023). Writes an audit.view row.' })
  entityHistory(@Param('type') type: string, @Param('id', ParseUUIDPipe) id: string, @Query() q: EntityHistoryQuery, @Req() req: Req_) {
    const all = !!req.principal?.permissions.has(Perm.AUDIT_READ);
    return this.prisma.runInTx(async () => {
      const page = await this.views.entityHistory(type, id, q, { all });
      await this.audit.record({
        action: AuditAction.AUDIT_VIEW,
        entityType: 'audit_log',
        after: { view: 'entity_history', entityType: type, entityId: id, rowCount: page.items.length, total: page.total },
      });
      if (!all) page.items.forEach((r) => ((r.ip = null), (r.requestId = null), (r.userAgent = null)));
      return page;
    });
  }

  @Get('custody')
  @RequirePermission(Perm.AUDIT_READ, Perm.AUDIT_READ_FINANCIAL)
  @ApiOperation({
    summary: 'Who held an asset on a date, or what a person held on a date, with the audit row that created each holding (FR-AUD-024). Finance-only holders may look up an asset, not a person.',
  })
  custody(@Query() q: CustodyQuery, @Req() req: Req_) {
    assertCustodyScope(q, req);
    return this.views.custodyAudited(q);
  }

  @Get('verify')
  @RequirePermission(Perm.AUDIT_READ)
  @ApiOperation({ summary: 'Chain verification status: last run, last sequence checked, OK, BROKEN or NEVER_RUN, and the breaks (SCR-78)' })
  verifyStatus() {
    return this.views.verifyStatus();
  }

  @Get('chain')
  @RequirePermission(Perm.JOBS_RUN, Perm.AUDIT_READ)
  @ApiOperation({ summary: 'Chain head and result of the last verification (FR-AUD-033)' })
  chain() {
    return this.query.chainStatus();
  }

  @Post('verify')
  @HttpCode(200)
  @RequirePermission(Perm.JOBS_RUN)
  @Audited(AuditAction.AUDIT_VERIFY)
  @ApiOperation({ summary: 'Run the audit chain verification now (FR-AUD-033). Always 200; see `ok` and `breaks`.' })
  async verify(@Body() body: VerifyChainBody) {
    const result = await this.verifier.verifyChain({ batchSize: body?.batchSize });
    // The result row is its own short transaction: verification never holds the chain lock.
    await this.prisma.runInTx(() =>
      this.audit.record({
        action: AuditAction.AUDIT_VERIFY,
        entityType: 'audit_log',
        after: {
          ok: result.ok,
          checked: result.checked,
          lastSequence: result.lastSequence,
          firstBreakSequence: result.firstBreakSequence,
          breakCount: result.breaks.length,
          code: result.code,
        },
      }),
    );
    return result;
  }
}

/** Finance (audit.read.financial only) may ask who held an asset, not what a named person held (person-level review stays with audit.read). */
function assertCustodyScope(q: CustodyQuery, req: Req_): void {
  if (req.principal?.permissions.has(Perm.AUDIT_READ)) return;
  if (q.userId) throw ApiError.forbidden('You can look up who held an asset. Looking up a person needs wider audit access.');
}

function stripUndefined(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

/** The same custody lookup at the path of the endpoint catalogue (SRS 5.2.2: GET /custody). */
@ApiTags('audit')
@ApiCookieAuth()
@Controller('custody')
export class CustodyController {
  constructor(private readonly views: AuditViewsService) {}

  @Get()
  @RequirePermission(Perm.AUDIT_READ, Perm.AUDIT_READ_FINANCIAL)
  @ApiOperation({ summary: 'Custody lookup: ?assetId=&date= or ?userId=&date= (FR-AUD-024). Finance-only holders may look up an asset, not a person.' })
  custody(@Query() q: CustodyQuery, @Req() req: Req_) {
    assertCustodyScope(q, req);
    return this.views.custodyAudited(q);
  }
}
