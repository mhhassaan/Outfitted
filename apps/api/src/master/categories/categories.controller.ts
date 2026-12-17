import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, Principal, RequirePermission } from '../../common/permissions';
import { ApiListQuery, ExportBody, ListParams, MPerm, ReasonBody } from '../master.util';
import { CategoryPage, CategoryResponse, CreateCategoryBody, ListCategoriesQuery, TagSequenceResponse, UpdateCategoryBody } from './categories.dto';
import { CategoriesService } from './categories.service';

@ApiTags('categories')
@ApiCookieAuth()
@Controller()
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get('categories')
  @Authenticated()
  @ApiListQuery('archived', 'kind', 'parentId', 'isLoanPoolEligible', 'isDeskBound')
  @ApiOperation({ summary: 'List categories (Page) or the tree (tree=true); filter[kind], [parentId], [archived]. Cost fields only with assets.cost.read (costMasked otherwise).' })
  @ApiOkResponse({ type: CategoryPage })
  @ApiErrorResponses(400, 401)
  list(@ListParams() q: ListCategoriesQuery, @CurrentPrincipal() p: Principal) {
    return this.categories.list(q, p);
  }

  @Post('categories/export')
  @HttpCode(200)
  @Authenticated()
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export (POST, UTF-8 BOM, formula safe); writes export.csv' })
  @ApiErrorResponses(400, 401)
  export(@Body() body: ExportBody, @Res() res: Response) {
    return this.categories.export(body, res);
  }

  @Post('categories')
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Create a category; creates the TagSequence row for its prefix' })
  @ApiCreatedResponse({ type: CategoryResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateCategoryBody, @CurrentPrincipal() p: Principal) {
    return this.categories.create(body, p);
  }

  @Get('categories/:id')
  @Authenticated()
  @ApiOperation({ summary: 'One category' })
  @ApiOkResponse({ type: CategoryResponse })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.categories.get(id, p);
  }

  @Patch('categories/:id')
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Edit or move; the kind cannot change once item models or licenses exist (409 IN_USE)' })
  @ApiOkResponse({ type: CategoryResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateCategoryBody, @CurrentPrincipal() p: Principal) {
    return this.categories.update(id, body, p);
  }

  @Post('categories/:id/archive')
  @HttpCode(200)
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_ARCHIVE)
  @ApiOperation({ summary: 'Archive (reason required); 409 IN_USE with active children, item models or licenses' })
  @ApiOkResponse({ type: CategoryResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  archive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonBody, @CurrentPrincipal() p: Principal) {
    return this.categories.archive(id, body.reason, p);
  }

  @Post('categories/:id/restore')
  @HttpCode(200)
  @RequirePermission(MPerm.SETTINGS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Restore an archived category' })
  @ApiOkResponse({ type: CategoryResponse })
  @ApiErrorResponses(401, 403, 404, 409, 422)
  restore(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.categories.restore(id, p);
  }

  @Get('tag-sequences')
  @RequirePermission(MPerm.SETTINGS_MANAGE, MPerm.SETTINGS_READ)
  @ApiOperation({ summary: 'Tag counters per prefix (the next number is shown, never advanced here)' })
  @ApiOkResponse({ type: [TagSequenceResponse] })
  @ApiErrorResponses(401, 403)
  tagSequences() {
    return this.categories.tagSequences();
  }
}
