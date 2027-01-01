import { ApiProperty } from '@nestjs/swagger';
import { NotificationType } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, ValidateNested } from 'class-validator';
import { OPTIONAL_NOTIFICATION_TYPES } from './notification-preferences';

export class NotificationPreferenceItem {
  @ApiProperty({ enum: NotificationType, enumName: 'NotificationType' })
  @IsIn(OPTIONAL_NOTIFICATION_TYPES, { message: 'This type of notice cannot be changed' })
  type!: NotificationType;

  @ApiProperty({ description: 'true: I want this type. false: I do not want it.' })
  @IsBoolean({ message: 'Enabled must be true or false' })
  enabled!: boolean;
}

/** The same shape GET /notifications/preferences returns: `items[{type, enabled}]`. A type that is not listed stays as it is. */
export class UpdateNotificationPreferencesBody {
  @ApiProperty({ type: [NotificationPreferenceItem], description: 'The choices to save. A critical type is refused with 400.' })
  @IsArray({ message: 'Items must be a list' })
  @ArrayMaxSize(100, { message: 'Items must have 100 entries or fewer' })
  @ValidateNested({ each: true })
  @Type(() => NotificationPreferenceItem)
  items!: NotificationPreferenceItem[];
}
