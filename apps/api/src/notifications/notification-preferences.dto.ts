import { ApiProperty } from '@nestjs/swagger';
import { NotificationType } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsIn } from 'class-validator';
import { OPTIONAL_NOTIFICATION_TYPES } from './notification-preferences';

export class UpdateNotificationPreferencesBody {
  @ApiProperty({
    enum: NotificationType,
    enumName: 'NotificationType',
    isArray: true,
    description: 'The complete list of types I do not want to receive. A critical type is refused with 400.',
  })
  @IsArray()
  @ArrayMaxSize(100)
  @IsIn(OPTIONAL_NOTIFICATION_TYPES, { each: true })
  disabled!: NotificationType[];
}
