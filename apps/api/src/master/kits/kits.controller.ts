import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, RequirePermission } from '../../common/permissions';
import { ApiListQuery, ListParams, MPerm } from '../master.util';
import { KitBody, KitPage, KitResponse, ListKitsQuery } from './kits.dto';
import { KitsService } from './kits.service';

@ApiTags('kits')
@ApiCookieAuth()
@Controller('kits')
export class KitsController {
  constructor(private readonly kits: KitsService) {}

  @Get()
  @Authenticated()
  @ApiListQuery('archived', 'departmentId', 'roleId')
  @ApiOperation({ summary: 'List joiner kits with their items (any signed-in user); filter[archived], filter[departmentId], q' })
  @ApiOkResponse({ type: KitPage })
  @ApiErrorResponses(400, 401)
  list(@ListParams() q: ListKitsQuery) {
    return this.kits.list(q);
  }

  @Post()
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.KIT_CREATE)
  @ApiOperation({ summary: 'Create a kit with its items' })
  @ApiCreatedResponse({ type: KitResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: KitBody) {
    return this.kits.create(body);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One kit with its items' })
  @ApiOkResponse({ type: KitResponse })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.kits.get(id);
  }

  @Put(':id')
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.KIT_UPDATE)
  @ApiOperation({ summary: 'Replace a kit: fields and the full item list' })
  @ApiOkResponse({ type: KitResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: KitBody) {
    return this.kits.update(id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.KIT_ARCHIVE)
  @ApiOperation({ summary: 'Archive a kit. 409 IN_USE while it is a department default or the base of another kit.' })
  @ApiOkResponse({ type: KitResponse })
  @ApiErrorResponses(401, 403, 404, 409)
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.kits.archive(id);
  }
}
