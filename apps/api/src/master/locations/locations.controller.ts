import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, RequirePermission } from '../../common/permissions';
import { ApiListQuery, ExportBody, ListParams, MPerm, ReasonBody } from '../master.util';
import { CreateLocationBody, ListLocationsQuery, LocationDetailResponse, LocationPage, UpdateLocationBody, VacantDesksQuery } from './locations.dto';
import { LocationsService } from './locations.service';

@ApiTags('locations')
@ApiCookieAuth()
@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  @Authenticated()
  @ApiListQuery('archived', 'parentId', 'floor', 'type', 'site')
  @ApiOperation({ summary: 'List locations (Page), or the nested tree with tree=true; filter[parentId], [floor], [type], [site], [archived]' })
  @ApiOkResponse({ type: LocationPage })
  @ApiErrorResponses(400, 401)
  list(@ListParams() q: ListLocationsQuery) {
    return this.locations.list(q);
  }

  @Get('vacant-desks')
  @Authenticated()
  @ApiListQuery('parentId', 'floor', 'site')
  @ApiOperation({ summary: 'Active desks with no user and no open assignment; filter[parentId] (subtree), [floor], [site]' })
  @ApiOkResponse({ type: LocationPage })
  @ApiErrorResponses(400, 401)
  vacant(@ListParams() q: VacantDesksQuery) {
    return this.locations.vacantDesks(q);
  }

  @Post('export')
  @HttpCode(200)
  @Authenticated()
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export (POST, UTF-8 BOM, formula safe); writes export.csv' })
  @ApiErrorResponses(400, 401)
  export(@Body() body: ExportBody, @Res() res: Response) {
    return this.locations.export(body, res);
  }

  @Post()
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Create a location in the tree (max 6 levels)' })
  @ApiCreatedResponse({ type: LocationDetailResponse })
  @ApiErrorResponses(400, 401, 403, 409, 422)
  create(@Body() body: CreateLocationBody) {
    return this.locations.create(body);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One location with its linked stock locations' })
  @ApiOkResponse({ type: LocationDetailResponse })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.locations.get(id);
  }

  @Patch(':id')
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Edit or move (parentId); a move that makes the location its own descendant is 409' })
  @ApiOkResponse({ type: LocationDetailResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateLocationBody) {
    return this.locations.update(id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_ARCHIVE)
  @ApiOperation({ summary: 'Archive (reason required). 409 IN_USE with the blocking records for assets, open assignments, stock above zero, users and active children' })
  @ApiOkResponse({ type: LocationDetailResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  archive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonBody) {
    return this.locations.archive(id, body.reason);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Restore an archived location' })
  @ApiOkResponse({ type: LocationDetailResponse })
  @ApiErrorResponses(401, 403, 404, 409, 422)
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.locations.restore(id);
  }
}
