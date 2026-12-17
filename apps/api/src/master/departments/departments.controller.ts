import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, Principal, RequirePermission } from '../../common/permissions';
import { ApiListQuery, ExportBody, ListParams, MPerm, ReasonBody } from '../master.util';
import { BulkDepartmentBody, BulkDepartmentResponse, CreateDepartmentBody, DepartmentPage, DepartmentResponse, ListDepartmentsQuery, UpdateDepartmentBody } from './departments.dto';
import { DepartmentsService } from './departments.service';

@ApiTags('departments')
@ApiCookieAuth()
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @Authenticated()
  @ApiListQuery('archived', 'headId', 'isProductTeam')
  @ApiOperation({ summary: 'List departments (any signed-in user); filter[archived], filter[headId], q' })
  @ApiOkResponse({ type: DepartmentPage })
  @ApiErrorResponses(400, 401)
  list(@ListParams() q: ListDepartmentsQuery) {
    return this.departments.list(q);
  }

  @Post('export')
  @HttpCode(200)
  @Authenticated()
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export of the list with the same q, sort and filters (UTF-8 BOM, formula safe); writes export.csv' })
  @ApiErrorResponses(400, 401)
  export(@Body() body: ExportBody, @Res() res: Response) {
    return this.departments.export(body, res);
  }

  @Post()
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Create a department; the head must be an ACTIVE user' })
  @ApiCreatedResponse({ type: DepartmentResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateDepartmentBody) {
    return this.departments.create(body);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One department' })
  @ApiOkResponse({ type: DepartmentResponse })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.get(id);
  }

  @Patch(':id')
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Rename, change head, parent, default kit' })
  @ApiOkResponse({ type: DepartmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateDepartmentBody) {
    return this.departments.update(id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_ARCHIVE)
  @ApiOperation({ summary: 'Archive (reason required). 409 IN_USE while ACTIVE users or active child departments remain.' })
  @ApiOkResponse({ type: DepartmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  archive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonBody) {
    return this.departments.archive(id, body.reason);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Restore an archived department (409 when its name or code is taken by an active one)' })
  @ApiOkResponse({ type: DepartmentResponse })
  @ApiErrorResponses(401, 403, 404, 409)
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.restore(id);
  }
}

@ApiTags('users')
@ApiCookieAuth()
@Controller('users/bulk-department')
export class BulkDepartmentController {
  constructor(private readonly departments: DepartmentsService) {}

  @Post()
  @HttpCode(200)
  @RequirePermission(MPerm.EMPLOYEES_MANAGE)
  @Audited(AuditAction.USER_BULK_DEPARTMENT)
  @ApiOperation({ summary: 'Move up to 200 users to a department, all or nothing; one audit row per user (FR-AUTH-035)' })
  @ApiOkResponse({ type: BulkDepartmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 422)
  bulk(@Body() body: BulkDepartmentBody, @CurrentPrincipal() principal: Principal) {
    return this.departments.bulkChange(body, principal);
  }
}
