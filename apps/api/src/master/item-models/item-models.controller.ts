import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, Principal, RequirePermission } from '../../common/permissions';
import { ApiListQuery, ExportBody, ListParams, MPerm, ReasonBody } from '../master.util';
import { CataloguePage, CatalogueQuery, CreateItemModelBody, ItemModelPage, ItemModelResponse, ListItemModelsQuery, UpdateItemModelBody } from './item-models.dto';
import { ItemModelsService } from './item-models.service';

@ApiTags('item-models')
@ApiCookieAuth()
@Controller('item-models')
export class ItemModelsController {
  constructor(private readonly models: ItemModelsService) {}

  @Get()
  @Authenticated()
  @ApiListQuery('archived', 'categoryId', 'isRequestable', 'kind', 'preferredVendorId', 'isSerialised')
  @ApiOperation({ summary: 'List item models; filter[categoryId], [kind], [isRequestable], [archived], q. Cost fields need assets.cost.read, reports.finance, purchases.read or catalogue.manage.' })
  @ApiOkResponse({ type: ItemModelPage })
  @ApiErrorResponses(400, 401)
  list(@ListParams() q: ListItemModelsQuery, @CurrentPrincipal() p: Principal) {
    return this.models.list(q, p);
  }

  @Get('catalogue')
  @RequirePermission(MPerm.REQUESTS_CREATE)
  @ApiListQuery('categoryId', 'kind', 'isSerialised')
  @ApiOperation({ summary: 'Requestable catalogue: active, requestable models in active categories; filter[kind], q. No cost fields.' })
  @ApiOkResponse({ type: CataloguePage })
  @ApiErrorResponses(400, 401, 403)
  catalogue(@ListParams() q: CatalogueQuery) {
    return this.models.catalogue(q);
  }

  @Post('export')
  @HttpCode(200)
  @Authenticated()
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export with custom field columns (POST, UTF-8 BOM, formula safe); writes export.csv' })
  @ApiErrorResponses(400, 401)
  export(@Body() body: ExportBody, @Res() res: Response, @CurrentPrincipal() p: Principal) {
    return this.models.export(body, res, p);
  }

  @Post()
  @RequirePermission(MPerm.CATALOGUE_MANAGE)
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Create an item model; customFields are validated against the category definitions' })
  @ApiCreatedResponse({ type: ItemModelResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateItemModelBody, @CurrentPrincipal() p: Principal) {
    return this.models.create(body, p);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One item model' })
  @ApiOkResponse({ type: ItemModelResponse })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.models.get(id, p);
  }

  @Patch(':id')
  @RequirePermission(MPerm.CATALOGUE_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Edit an item model' })
  @ApiOkResponse({ type: ItemModelResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateItemModelBody, @CurrentPrincipal() p: Principal) {
    return this.models.update(id, body, p);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission(MPerm.CATALOGUE_MANAGE)
  @Audited(AuditAction.MASTER_ARCHIVE)
  @ApiOperation({ summary: 'Archive (reason required); existing records keep the reference' })
  @ApiOkResponse({ type: ItemModelResponse })
  @ApiErrorResponses(400, 401, 403, 404)
  archive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonBody, @CurrentPrincipal() p: Principal) {
    return this.models.archive(id, body.reason, p);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermission(MPerm.CATALOGUE_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Restore an archived item model' })
  @ApiOkResponse({ type: ItemModelResponse })
  @ApiErrorResponses(401, 403, 404, 409, 422)
  restore(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.models.restore(id, p);
  }
}
