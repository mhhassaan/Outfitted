import { Body, Controller, Delete, Get, Param, Put, Query } from '@nestjs/common';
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
  @ApiOperation({ summary: 'Set a company default or a category override (reason required)' })
  set(@Param('key') key: string, @Body() body: SetSettingBody) {
    return this.settings.set({ key, value: body.value, categoryId: body.categoryId, reason: body.reason });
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
