import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { ClearanceService } from './clearance.service';
import { DepartureService } from './departure.service';
import { EmployeeEventsService } from './employee-events.service';
import { CancelEventBody, CreateEventBody, DepartureReassignBody, ListClearancesQuery, ListEventsQuery, PatchClearanceLineBody, PreviewQuery, SignoffBody, VacantDesksQuery } from './employees.dto';
import { PeoplePerm } from './people-permissions';

@ApiTags('employee-events')
@ApiCookieAuth()
@Controller('employee-events')
export class EmployeeEventsController {
  constructor(
    private readonly events: EmployeeEventsService,
    private readonly departure: DepartureService,
    private readonly clearance: ClearanceService,
  ) {}

  @Get()
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'Joiner, leaver and mover events (filters type, status, userId, effectiveFrom, effectiveTo)' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() q: ListEventsQuery, @CurrentPrincipal() principal: Principal) {
    return this.events.list(q, principal);
  }

  @Post()
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  // The audit row is employee.joiner, employee.leaver or employee.mover by `type`; the inventory test reads one name per route.
  @Audited(AuditAction.EMPLOYEE_JOINER)
  @ApiOperation({ summary: 'Start a JOINER (kit request, desk), LEAVER (NOTICE, return lines, clearance lines) or MOVER event' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  create(@Body() body: CreateEventBody, @CurrentPrincipal() principal: Principal) {
    return this.events.create(body, principal);
  }

  @Get('vacant-desks')
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  @ApiOperation({ summary: 'Desks nobody uses, for the joiner and mover forms' })
  @ApiErrorResponses(400, 401, 403)
  vacantDesks(@Query() q: VacantDesksQuery) {
    return this.events.vacantDesks(q);
  }

  @Get('joiner-preview')
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  @ApiOperation({ summary: 'Kit that a joiner would receive (lines, cost estimate), before the event is created' })
  @ApiErrorResponses(400, 401, 403, 404)
  joinerPreview(@Query() q: PreviewQuery) {
    return this.events.joinerPreview(q);
  }

  @Get('mover-preview')
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  @ApiOperation({ summary: 'Desk-bound review and kit differences of a planned move' })
  @ApiErrorResponses(400, 401, 403, 404)
  moverPreview(@Query() q: PreviewQuery) {
    return this.events.moverPreview(q);
  }

  @Get(':id')
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'Event with clearance lines, generated requests and reassignment counts' })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.events.get(id, principal);
  }

  @Get(':id/departure')
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  @ApiOperation({ summary: 'Departure checklist of a leaver with the chosen replacement of each item (FR-ASG-047)' })
  @ApiErrorResponses(401, 403, 404)
  departureChecklist(@Param('id', ParseUUIDPipe) id: string) {
    return this.departure.checklist(id);
  }

  @Post(':id/departure/reassign')
  @HttpCode(200)
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  @Audited(AuditAction.EMPLOYEE_REASSIGN_REPORT)
  @ApiOperation({ summary: 'Hand over reports, departments, tickets, licenses, stock contacts and approval steps in one transaction; open requests and reservations are cancelled' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  reassign(@Param('id', ParseUUIDPipe) id: string, @Body() body: DepartureReassignBody, @CurrentPrincipal() principal: Principal) {
    return this.departure.reassign(id, body, principal);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  @Audited(AuditAction.EMPLOYEE_JOINER)
  @ApiOperation({ summary: 'Cancel an open event with a reason; spawned requests are cancelled and a leaver is restored to ACTIVE' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: CancelEventBody, @CurrentPrincipal() principal: Principal) {
    return this.events.cancel(id, body.reason, principal);
  }

  @Get(':id/clearance')
  @RequirePermission(PeoplePerm.EMPLOYEES_READ, PeoplePerm.CLEARANCE_SIGNOFF)
  @ApiOperation({ summary: 'Clearance lines with status, seat revocations, sign-offs and whether Clear would succeed' })
  @ApiErrorResponses(401, 403, 404)
  clearanceDetail(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.clearance.detail(id, principal);
  }

  @Post(':id/signoff')
  @HttpCode(200)
  @RequirePermission(PeoplePerm.CLEARANCE_SIGNOFF)
  @Audited(AuditAction.CLEARANCE_SIGNOFF)
  @ApiOperation({ summary: 'IT or Admin sign-off of a leaver clearance (two different people)' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  signoff(@Param('id', ParseUUIDPipe) id: string, @Body() body: SignoffBody, @CurrentPrincipal() principal: Principal) {
    return this.clearance.signoff(id, body, principal);
  }

  @Post(':id/clear')
  @HttpCode(200)
  @RequirePermission(PeoplePerm.CLEARANCE_SIGNOFF, PeoplePerm.EMPLOYEES_MANAGE)
  @Audited(AuditAction.EMPLOYEE_LEAVER)
  @ApiOperation({
    summary:
      'Complete the leaver clearance (HR may only try it: it shows the block list and never completes). 409 CLEARANCE_BLOCKED while lines are open, seats not revoked or a sign-off is missing; 409 DEPARTURE_OPEN while a handover is open',
  })
  @ApiErrorResponses(401, 403, 404, 409)
  clear(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.clearance.clear(id, principal);
  }
}

@ApiTags('clearance')
@ApiCookieAuth()
@Controller()
export class ClearanceController {
  constructor(private readonly clearance: ClearanceService) {}

  @Get('clearances')
  @RequirePermission(PeoplePerm.EMPLOYEES_READ, PeoplePerm.CLEARANCE_SIGNOFF)
  @ApiOperation({ summary: 'Open (or cleared) offboardings with lines open, sign-offs and due date' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() q: ListClearancesQuery, @CurrentPrincipal() principal: Principal) {
    return this.clearance.list(q, principal);
  }

  @Patch('clearance-lines/:id')
  @RequirePermission(PeoplePerm.ASSETS_ASSIGN, PeoplePerm.LICENSES_ASSIGN, PeoplePerm.LOANS_MANAGE)
  @Audited(AuditAction.ASSIGNMENT_RETURN)
  @ApiOperation({ summary: 'Close a clearance line: returned, damaged, missing, waived or escalated to HR. Closes the Assignment, Loan or LicenseSeat too' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  patchLine(@Param('id', ParseUUIDPipe) id: string, @Body() body: PatchClearanceLineBody, @CurrentPrincipal() principal: Principal) {
    return this.clearance.patchLine(id, body, principal);
  }
}
