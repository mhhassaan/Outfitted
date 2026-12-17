import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction } from './audit-actions';
import { AuditQueryService } from './audit-query.service';
import { AuditVerifier } from './audit-verifier';
import { AuditService } from './audit.service';
import { AuditViewsService } from './audit-views.service';
import { CustodyQuery, EntityHistoryQuery, ListAuditLogsQuery, UserActivityQuery, VerifyChainBody } from './audit.dto';
import { Audited } from './audited.decorator';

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
  @RequirePermission(Perm.AUDIT_READ)
  @ApiOperation({ summary: 'Who held an asset on a date, or what a person held on a date, with the audit row that created each holding (FR-AUD-024)' })
  custody(@Query() q: CustodyQuery) {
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
  @RequirePermission(Perm.AUDIT_READ)
  @ApiOperation({ summary: 'Custody lookup: ?assetId=&date= or ?userId=&date= (FR-AUD-024)' })
  custody(@Query() q: CustodyQuery) {
    return this.views.custodyAudited(q);
  }
}
