import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction } from './audit-actions';
import { AuditQueryService } from './audit-query.service';
import { AuditVerifier } from './audit-verifier';
import { AuditService } from './audit.service';
import { ListAuditLogsQuery, VerifyChainBody } from './audit.dto';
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
