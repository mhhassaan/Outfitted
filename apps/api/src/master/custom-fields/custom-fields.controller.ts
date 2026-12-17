import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, RequirePermission } from '../../common/permissions';
import { ApiListQuery, ExportBody, ListParams, MPerm, ReasonBody } from '../master.util';
import { CreateCustomFieldBody, CustomFieldPage, CustomFieldResponse, EffectiveFieldResponse, EffectiveFieldsQuery, ListCustomFieldsQuery, UpdateCustomFieldBody } from './custom-fields.dto';
import { CustomFieldsService } from './custom-fields.service';

@ApiTags('custom-fields')
@ApiCookieAuth()
@Controller('custom-fields')
export class CustomFieldsController {
  constructor(private readonly fields: CustomFieldsService) {}

  @Get()
  @Authenticated()
  @ApiListQuery('archived', 'categoryId', 'target', 'type')
  @ApiOperation({ summary: 'List definitions; filter[categoryId], [target], [type], [archived]' })
  @ApiOkResponse({ type: CustomFieldPage })
  @ApiErrorResponses(400, 401)
  list(@ListParams() q: ListCustomFieldsQuery) {
    return this.fields.list(q);
  }

  @Get('effective')
  @Authenticated()
  @ApiOperation({ summary: 'Active definitions that apply to a category (own and inherited) and target, for forms' })
  @ApiOkResponse({ type: [EffectiveFieldResponse] })
  @ApiErrorResponses(400, 401, 404)
  effective(@Query() q: EffectiveFieldsQuery) {
    return this.fields.effective(q.categoryId, q.target);
  }

  @Post('export')
  @HttpCode(200)
  @Authenticated()
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export (POST, UTF-8 BOM, formula safe); writes export.csv' })
  @ApiErrorResponses(400, 401)
  export(@Body() body: ExportBody, @Res() res: Response) {
    return this.fields.export(body, res);
  }

  @Post()
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.CUSTOMFIELD_CREATE)
  @ApiOperation({ summary: 'Create a definition; 409 when the key exists in the category, a parent or a child' })
  @ApiCreatedResponse({ type: CustomFieldResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateCustomFieldBody) {
    return this.fields.create(body);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One definition' })
  @ApiOkResponse({ type: CustomFieldResponse })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.fields.get(id);
  }

  @Patch(':id')
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.CUSTOMFIELD_UPDATE)
  @ApiOperation({ summary: 'Edit; type and key are immutable once values exist, a used dropdown option cannot be removed (409 CONFLICT)' })
  @ApiOkResponse({ type: CustomFieldResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateCustomFieldBody) {
    return this.fields.update(id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.CUSTOMFIELD_ARCHIVE)
  @ApiOperation({ summary: 'Archive (reason required); saved values are kept and hidden on forms' })
  @ApiOkResponse({ type: CustomFieldResponse })
  @ApiErrorResponses(400, 401, 403, 404)
  archive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonBody) {
    return this.fields.archive(id, body.reason);
  }
}
