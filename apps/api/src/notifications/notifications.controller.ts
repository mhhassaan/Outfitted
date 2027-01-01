import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { NotificationType } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Authenticated, Principal } from '../common/permissions';
import { UpdateNotificationPreferencesBody } from './notification-preferences.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiCookieAuth()
@Authenticated()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List notifications in my inbox, newest first (FR-NTF-020)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  @ApiQuery({ name: 'unread', required: false, type: Boolean })
  @ApiQuery({ name: 'type', required: false, enum: NotificationType, enumName: 'NotificationType' })
  @ApiQuery({ name: 'from', required: false, type: String, description: 'First day in Asia/Karachi (YYYY-MM-DD)' })
  @ApiQuery({ name: 'to', required: false, type: String, description: 'Last day in Asia/Karachi (YYYY-MM-DD)' })
  @ApiOkResponse({ description: 'A page of notifications with items, total, page and pageSize' })
  @ApiErrorResponses(400, 401)
  list(@CurrentPrincipal() principal: Principal, @Query() query: Record<string, unknown>) {
    return this.notifications.list(principal.userId, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Count my unread inbox notifications (FR-NTF-003)' })
  @ApiOkResponse({ description: '{count}' })
  @ApiErrorResponses(401)
  unreadCount(@CurrentPrincipal() principal: Principal) {
    return this.notifications.unreadCount(principal.userId);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'My notification choices: every optional type with enabled true or false (FR-NTF-017)' })
  @ApiOkResponse({ description: '{items[{type, enabled}], criticalTypes[]}. Critical types always arrive.' })
  @ApiErrorResponses(401)
  preferences(@CurrentPrincipal() principal: Principal) {
    return this.notifications.preferences(principal.userId);
  }

  @Put('preferences')
  @Audited(AuditAction.NOTIFICATION_PREFERENCES_UPDATE)
  @ApiOperation({
    summary: 'Save my notification choices (FR-NTF-017)',
    description: 'The body has the same shape as the GET answer: `items[{type, enabled}]`. A type that is not listed stays as it is.',
  })
  @ApiOkResponse({ description: 'The same shape as GET /notifications/preferences' })
  @ApiErrorResponses(400, 401)
  updatePreferences(@CurrentPrincipal() principal: Principal, @Body() body: UpdateNotificationPreferencesBody) {
    return this.notifications.updatePreferences(principal.userId, body.items);
  }

  @Post('read-all')
  @HttpCode(200)
  @Audited(AuditAction.NOTIFICATION_READ_ALL)
  @ApiOperation({ summary: 'Mark my entire inbox as read (FR-NTF-003)' })
  @ApiOkResponse({ description: '{updated}' })
  @ApiErrorResponses(401)
  readAll(@CurrentPrincipal() principal: Principal) {
    return this.notifications.changeAll(principal.userId, true);
  }

  @Post('unread-all')
  @HttpCode(200)
  @Audited(AuditAction.NOTIFICATION_UNREAD_ALL)
  @ApiOperation({ summary: 'Mark my entire inbox as unread (FR-NTF-020)' })
  @ApiOkResponse({ description: '{updated}' })
  @ApiErrorResponses(401)
  unreadAll(@CurrentPrincipal() principal: Principal) {
    return this.notifications.changeAll(principal.userId, false);
  }

  @Post(':id/read')
  @HttpCode(200)
  @Audited(AuditAction.NOTIFICATION_READ)
  @ApiOperation({ summary: 'Mark one of my notifications as read' })
  @ApiOkResponse({ description: 'The notification' })
  @ApiErrorResponses(401, 404)
  read(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.change(principal.userId, id, 'read');
  }

  @Post(':id/unread')
  @HttpCode(200)
  @Audited(AuditAction.NOTIFICATION_UNREAD)
  @ApiOperation({ summary: 'Mark one of my notifications as unread' })
  @ApiOkResponse({ description: 'The notification' })
  @ApiErrorResponses(401, 404)
  unread(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.change(principal.userId, id, 'unread');
  }

  @Delete(':id')
  @HttpCode(204)
  @Audited(AuditAction.NOTIFICATION_DISMISS)
  @ApiOperation({ summary: 'Dismiss one of my notifications from the inbox' })
  @ApiNoContentResponse()
  @ApiErrorResponses(401, 404)
  async dismiss(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.notifications.change(principal.userId, id, 'dismiss');
  }
}
