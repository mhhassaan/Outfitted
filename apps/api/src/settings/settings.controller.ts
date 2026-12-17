import { Body, Controller, Delete, Get, Param, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsDefined, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { Perm, Public, RequirePermission } from '../common/permissions';
import { SettingsService } from './settings.service';

export class SetSettingBody {
  /** Any JSON value; validated against the key's typed schema. */
  @IsDefined() value: unknown;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsString() @Length(10, 1000) reason!: string;
}

export class ClearOverrideQuery {
  @IsUUID() categoryId!: string;
  @IsString() @Length(10, 1000) reason!: string;
}

export class ListSettingsQuery {
  @IsOptional() @IsUUID() categoryId?: string;
}

@ApiTags('settings')
@ApiCookieAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get('public')
  @Public()
  @ApiOperation({ summary: 'Public settings (threshold, loan period, calendar, currency)' })
  publicSettings() {
    return this.settings.publicMap();
  }

  @Get()
  @RequirePermission(Perm.SETTINGS_READ, Perm.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'All settings with their resolved value' })
  async list(@Query() q: ListSettingsQuery) {
    return { items: await this.settings.all({ categoryId: q.categoryId }) };
  }

  @Put(':key')
  @RequirePermission(Perm.SETTINGS_MANAGE)
  @Audited(AuditAction.SETTING_UPDATE)
  @ApiOperation({
    summary: 'Set a company default or a category override (reason required). A change to approver.* answers 202 with a pending two-person change (FR-CFG-032).',
  })
  async set(@Param('key') key: string, @Body() body: SetSettingBody, @Res({ passthrough: true }) res: Response) {
    const r = await this.settings.setOrPropose({ key, value: body.value, categoryId: body.categoryId, reason: body.reason });
    if (r.status === 'PENDING_CONFIRMATION') {
      res.status(202);
      return r;
    }
    return r.setting;
  }

  @Delete(':key')
  @RequirePermission(Perm.SETTINGS_MANAGE)
  @Audited(AuditAction.SETTING_UPDATE)
  @ApiOperation({ summary: 'Remove a category override (reason required)' })
  async clear(@Param('key') key: string, @Query() q: ClearOverrideQuery) {
    await this.settings.clearOverride({ key, categoryId: q.categoryId, reason: q.reason });
    return { ok: true };
  }
}
