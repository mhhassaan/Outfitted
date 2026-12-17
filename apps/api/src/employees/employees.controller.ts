import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { BulkDepartmentBody, ContractsEndingQuery, ExportEmployeesBody, ListEmployeesQuery, TreeQuery } from './employees.dto';
import { EmployeesService } from './employees.service';
import { PeoplePerm } from './people-permissions';

/** Employee directory, detail, org tree and the holdings sheet (SRS 3.1 FR-AUTH-016, FR-AUTH-036, SCR-24 to 26, 103, 109). */
@ApiTags('employees')
@ApiCookieAuth()
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'Employee directory inside the caller scope: filters department, floor (own field), manager, status, employment type' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() q: ListEmployeesQuery, @CurrentPrincipal() principal: Principal) {
    return this.employees.list(q, principal);
  }

  @Post('export')
  @HttpCode(200)
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export of the directory with the same filters, inside the caller scope; writes export.csv' })
  @ApiErrorResponses(400, 401, 403)
  exportCsv(@Body() body: ExportEmployeesBody, @CurrentPrincipal() principal: Principal, @Res() res: Response) {
    return this.employees.exportCsv(body, principal, res);
  }

  @Post('tree/export')
  @HttpCode(200)
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export of the organisation tree (scope ALL only); writes export.csv' })
  @ApiErrorResponses(400, 401, 403)
  exportTree(@Body() body: TreeQuery, @CurrentPrincipal() principal: Principal, @Res() res: Response) {
    return this.employees.exportTreeCsv(body, principal, res);
  }

  @Get('tree')
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'Read-only organisation tree from managerId: nodes, cycles, and users with no manager or an inactive manager (scope ALL only)' })
  @ApiErrorResponses(401, 403)
  tree(@Query() q: TreeQuery, @CurrentPrincipal() principal: Principal) {
    return this.employees.tree(q, principal);
  }

  @Get(':id')
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'One employee with holdings and events timeline; outside the caller scope the answer is 404' })
  @ApiErrorResponses(401, 403, 404)
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.employees.detail(id, principal);
  }

  @Get(':id/holdings-sheet')
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'Data of the printable holdings sheet (needs employees.read and assets.read)' })
  @ApiErrorResponses(401, 403, 404)
  sheet(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.employees.holdingsSheet(id, principal);
  }

  @Get(':id/holdings-sheet/pdf')
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'The holdings sheet as a PDF; writes an export.pdf audit row' })
  @ApiOkResponse({ description: 'application/pdf' })
  @ApiErrorResponses(401, 403, 404)
  async sheetPdf(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal, @Res() res: Response) {
    const pdf = await this.employees.holdingsSheetPdf(id, principal);
    res
      .status(200)
      .set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="holdings-${id}.pdf"`, 'Content-Length': String(pdf.length) })
      .end(pdf);
  }
}

/**
 * Routes of the `/users` family that belong to the people slice. They are declared before the UsersController in the
 * module graph so `/users/contracts-ending` is not read as `/users/:id`.
 */
@ApiTags('employees')
@ApiCookieAuth()
@Controller('users')
export class UserPeopleController {
  constructor(private readonly employees: EmployeesService) {}

  @Get('contracts-ending')
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  @ApiOperation({ summary: 'Non-permanent staff whose contract ends within `days`, with days left and holdings count (SCR-104)' })
  @ApiErrorResponses(400, 401, 403)
  contractsEnding(@Query() q: ContractsEndingQuery) {
    return this.employees.contractsEnding(q);
  }

  @Post('bulk-department')
  @HttpCode(200)
  @RequirePermission(PeoplePerm.EMPLOYEES_MANAGE)
  @Audited(AuditAction.USER_BULK_DEPARTMENT)
  @ApiOperation({ summary: 'Change the department of up to 200 users, all or nothing, one audit row per user' })
  @ApiErrorResponses(400, 401, 403, 422)
  bulk(@Body() body: BulkDepartmentBody) {
    return this.employees.bulkDepartment(body);
  }

  @Get(':id/holdings')
  @RequirePermission(PeoplePerm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'Open assets, seats, loans and tickets of a person (404 outside the caller scope)' })
  @ApiErrorResponses(401, 403, 404)
  holdings(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.employees.holdingsOf(id, principal);
  }
}
