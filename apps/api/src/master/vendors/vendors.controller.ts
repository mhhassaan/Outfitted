import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, Principal, RequirePermission } from '../../common/permissions';
import { ApiListQuery, ExportBody, ListParams, MPerm, ReasonBody } from '../master.util';
import { CreateVendorBody, ListVendorsQuery, UpdateVendorBody, VendorPage, VendorResponse } from './vendors.dto';
import { VendorsService } from './vendors.service';

@ApiTags('vendors')
@ApiCookieAuth()
@Controller('vendors')
export class VendorsController {
  constructor(private readonly vendors: VendorsService) {}

  @Get()
  @Authenticated()
  @ApiListQuery('archived', 'isRepairShop')
  @ApiOperation({ summary: 'List vendors (any signed-in user); contact and tax detail only with purchases.read or vendors.manage (contactMasked)' })
  @ApiOkResponse({ type: VendorPage })
  @ApiErrorResponses(400, 401)
  list(@ListParams() q: ListVendorsQuery, @CurrentPrincipal() p: Principal) {
    return this.vendors.list(q, p);
  }

  @Post('export')
  @HttpCode(200)
  @Authenticated()
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'CSV export (POST, UTF-8 BOM, formula safe); writes export.csv' })
  @ApiErrorResponses(400, 401)
  export(@Body() body: ExportBody, @Res() res: Response, @CurrentPrincipal() p: Principal) {
    return this.vendors.export(body, res, p);
  }

  @Post()
  @RequirePermission(MPerm.VENDORS_MANAGE)
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Create a vendor; documents are attached through /attachments with ownerType VENDOR' })
  @ApiCreatedResponse({ type: VendorResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateVendorBody, @CurrentPrincipal() p: Principal) {
    return this.vendors.create(body, p);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One vendor' })
  @ApiOkResponse({ type: VendorResponse })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.vendors.get(id, p);
  }

  @Patch(':id')
  @RequirePermission(MPerm.VENDORS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Edit a vendor' })
  @ApiOkResponse({ type: VendorResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateVendorBody, @CurrentPrincipal() p: Principal) {
    return this.vendors.update(id, body, p);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission(MPerm.VENDORS_MANAGE)
  @Audited(AuditAction.MASTER_ARCHIVE)
  @ApiOperation({ summary: 'Archive (reason required); references on old records stay' })
  @ApiOkResponse({ type: VendorResponse })
  @ApiErrorResponses(400, 401, 403, 404)
  archive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonBody, @CurrentPrincipal() p: Principal) {
    return this.vendors.archive(id, body.reason, p);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermission(MPerm.VENDORS_MANAGE)
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Restore an archived vendor (409 when the name is taken by an active one)' })
  @ApiOkResponse({ type: VendorResponse })
  @ApiErrorResponses(401, 403, 404, 409)
  restore(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.vendors.restore(id, p);
  }
}
