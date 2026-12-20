import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOperation, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Matches } from 'class-validator';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { ReportLossBody } from '../disposals/disposals.dto';
import { flatQuery } from '../assets/flat-query';
import { MaintenanceJobsService } from './maintenance-jobs.service';
import { MaintPerm } from './maintenance-permissions';
import {
  CancelTicketBody,
  CloseTicketBody,
  CommentBody,
  CreateScheduleBody,
  CreateTicketBody,
  DeclineRetireBody,
  IssueLoanerBody,
  ReopenTicketBody,
  ReturnLoanerBody,
  UpdateScheduleBody,
  UpdateTicketBody,
} from './maintenance.dto';
import { SchedulesService } from './schedules.service';
import { TicketsQueryService } from './tickets-query.service';
import { TicketsService } from './tickets.service';

const docs =
  (...filters: string[]) =>
  (target: object, key: string | symbol, d: PropertyDescriptor) =>
    [
      ApiQuery({ name: 'page', required: false }),
      ApiQuery({ name: 'pageSize', required: false }),
      ApiQuery({ name: 'sort', required: false }),
      ApiQuery({ name: 'q', required: false }),
      ...filters.map((f) => ApiQuery({ name: `filter[${f}]`, required: false })),
    ].forEach((f) => f(target, key, d));

/** Maintenance tickets (SRS 5.2 "Tickets and maintenance schedules"). Row scope of tickets.read: own, team or all. */
@ApiTags('tickets')
@ApiCookieAuth()
@Controller('tickets')
export class TicketsController {
  constructor(
    private readonly tickets: TicketsService,
    private readonly query: TicketsQueryService,
  ) {}

  @Get()
  @RequirePermission(MaintPerm.READ)
  @docs('status', 'priority', 'assetId', 'assigneeId', 'reportedById', 'type', 'warrantyClaim', 'recommendRetire', 'openedFrom', 'openedTo')
  @ApiOperation({ summary: 'Tickets in the caller scope (own, team or all), newest first' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    return this.query.list(flatQuery(raw), p);
  }

  @Get('assignees')
  @RequirePermission(MaintPerm.MANAGE)
  @ApiOperation({ summary: 'IT users a ticket or schedule can be assigned to' })
  @ApiErrorResponses(401, 403)
  assignees() {
    return this.query.assignees();
  }

  @Get('asset-summary/:assetId')
  @RequirePermission(MaintPerm.READ)
  @ApiOperation({ summary: 'Repair history of one asset: fault count, downtime and total repair cost (cost null without cost rights)' })
  @ApiErrorResponses(401, 403, 404)
  assetSummary(@Param('assetId', ParseUUIDPipe) assetId: string, @CurrentPrincipal() p: Principal) {
    return this.query.assetSummary(assetId, p);
  }

  @Get(':id')
  @RequirePermission(MaintPerm.READ)
  @ApiOperation({ summary: 'Ticket with asset, warranty end, costs, comments, loaner, repair-or-replace advice and the actions open to the caller' })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.query.detail(id, p);
  }

  @Post()
  @RequirePermission(MaintPerm.CREATE)
  @Audited(AuditAction.TICKET_CREATE)
  @ApiOperation({ summary: 'Report a fault: opens a CORRECTIVE ticket and moves the asset to IN_REPAIR in one transaction' })
  @ApiCreatedResponse({ description: 'The ticket' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  create(@Body() body: CreateTicketBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.create(body, p);
  }

  @Patch(':id')
  @RequirePermission(MaintPerm.MANAGE)
  @Audited(AuditAction.TICKET_STATUS_CHANGE)
  @ApiOperation({ summary: 'Triage and update: status along the allowed map, assignee, vendor, warranty claim, costs, downtime, resolution' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateTicketBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.update(id, body, p);
  }

  @Post(':id/report-lost')
  @RequirePermission(MaintPerm.MANAGE)
  @Audited('writeoff.request')
  @ApiOperation({ summary: 'Report a loss from a maintenance ticket and open a write-off' })
  reportLost(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReportLossBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.reportLost(id, body, p);
  }

  @Post(':id/loaner')
  @HttpCode(200)
  @RequirePermission(MaintPerm.MANAGE)
  @Audited(AuditAction.TICKET_ASSIGN)
  @ApiOperation({ summary: 'Issue a loaner from stock: assigned to the holder and linked to the ticket' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  issueLoaner(@Param('id', ParseUUIDPipe) id: string, @Body() body: IssueLoanerBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.issueLoaner(id, body.assetId, p);
  }

  @Post(':id/loaner/return')
  @HttpCode(200)
  @RequirePermission(MaintPerm.MANAGE)
  @Audited(AuditAction.TICKET_ASSIGN)
  @ApiOperation({ summary: 'Take the loaner back to stock before the ticket closes' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  returnLoaner(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReturnLoanerBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.returnLoaner(id, body.dataWipeMethod, p);
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission(MaintPerm.MANAGE, MaintPerm.CREATE)
  @Audited(AuditAction.TICKET_STATUS_CHANGE)
  @ApiOperation({ summary: 'Close: IT resolves and closes in one step, the reporter confirms a repaired ticket. A loaner still out is collected. With recommendRetire the asset stays IN_REPAIR' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  close(@Param('id', ParseUUIDPipe) id: string, @Body() body: CloseTicketBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.close(id, body, p);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(MaintPerm.MANAGE, MaintPerm.CREATE)
  @Audited(AuditAction.TICKET_STATUS_CHANGE)
  @ApiOperation({ summary: 'Cancel with a reason: IT before the ticket is repaired, the reporter while it is still OPEN. The asset returns to its previous status' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: CancelTicketBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.cancel(id, body, p);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @RequirePermission(MaintPerm.MANAGE, MaintPerm.CREATE)
  @Audited(AuditAction.TICKET_REOPEN)
  @ApiOperation({ summary: 'Reopen a RESOLVED or CLOSED ticket within ticket.reopenDays, with a reason' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  reopen(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReopenTicketBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.reopen(id, body, p);
  }

  @Post(':id/retire/decline')
  @HttpCode(200)
  @RequirePermission(MaintPerm.MANAGE)
  @Audited(AuditAction.TICKET_STATUS_CHANGE)
  @ApiOperation({ summary: 'Decline the retirement recommendation with a reason: the flag clears and the asset leaves IN_REPAIR' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  declineRetire(@Param('id', ParseUUIDPipe) id: string, @Body() body: DeclineRetireBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.declineRetire(id, body, p);
  }

  @Post(':id/comments')
  @RequirePermission(MaintPerm.READ)
  @Audited(AuditAction.TICKET_COMMENT)
  @ApiOperation({ summary: 'Add a comment to the ticket thread; the reporter, holder and assignee are notified' })
  @ApiCreatedResponse({ description: 'The comment' })
  @ApiErrorResponses(400, 401, 403, 404)
  comment(@Param('id', ParseUUIDPipe) id: string, @Body() body: CommentBody, @CurrentPrincipal() p: Principal) {
    return this.tickets.comment(id, body.body, p);
  }
}

@ApiTags('tickets')
@ApiCookieAuth()
@Controller('maintenance-schedules')
export class MaintenanceSchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  @Get()
  @RequirePermission(MaintPerm.MANAGE)
  @docs('active', 'assetId', 'categoryId')
  @ApiOperation({ summary: 'Preventive maintenance schedules' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() raw: Record<string, unknown>) {
    return this.schedules.list(flatQuery(raw));
  }

  @Get(':id')
  @RequirePermission(MaintPerm.MANAGE)
  @ApiOperation({ summary: 'One schedule' })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.schedules.get(id);
  }

  @Post()
  @RequirePermission(MaintPerm.MANAGE)
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Create a schedule for one asset or one category (interval, next due date, lead days, checklist)' })
  @ApiCreatedResponse({ description: 'The schedule' })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateScheduleBody) {
    return this.schedules.create(body);
  }

  @Patch(':id')
  @RequirePermission(MaintPerm.MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Change a schedule, or pause and resume it with active' })
  @ApiErrorResponses(400, 401, 403, 404)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateScheduleBody) {
    return this.schedules.update(id, body);
  }
}

class RunBody {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Business day to run for (Asia/Karachi). Defaults to today.' }) @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) asOf?: string;
}

/** On demand runs of the maintenance jobs (SRS 5.4). */
@ApiTags('jobs')
@ApiCookieAuth()
@Controller('jobs')
export class MaintenanceJobsController {
  constructor(private readonly jobs: MaintenanceJobsService) {}

  @Post('maintenance-schedules/run')
  @HttpCode(200)
  @RequirePermission(MaintPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Raise PREVENTIVE tickets for schedules within their lead days and move the due date on (idempotent)' })
  @ApiErrorResponses(400, 401, 403)
  schedules(@Body() body: RunBody, @CurrentPrincipal() p: Principal) {
    return this.jobs.runSchedules({ trigger: 'MANUAL', userId: p.userId, asOf: body.asOf });
  }

  @Post('ticket-auto-close/run')
  @HttpCode(200)
  @RequirePermission(MaintPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Close tickets RESOLVED for ticket.autoCloseDays with no reopen (ticket.autoclose)' })
  @ApiErrorResponses(400, 401, 403)
  autoClose(@Body() body: RunBody, @CurrentPrincipal() p: Principal) {
    return this.jobs.runAutoClose({ trigger: 'MANUAL', userId: p.userId, asOf: body.asOf });
  }
}
