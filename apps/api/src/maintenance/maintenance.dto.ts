import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { PRIORITIES, TICKET_STATUSES, TICKET_TYPES } from './maintenance-permissions';

const asString = ({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value);
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const HOURS = /^\d{1,6}(\.\d{1,2})?$/;
const WIPE_METHODS = ['CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateTicketBody {
  @ApiProperty() @IsUUID() assetId!: string;
  @ApiPropertyOptional({ maxLength: 150, description: 'Defaults to the first 150 characters of the description.' }) @IsOptional() @IsString() @Length(1, 150) title?: string;
  @ApiProperty({ minLength: 10, maxLength: 2000 }) @IsString() @Length(10, 2000) description!: string;
  @ApiPropertyOptional({ enum: PRIORITIES, default: 'MEDIUM' }) @IsOptional() @IsIn(PRIORITIES) priority?: (typeof PRIORITIES)[number];
  @ApiPropertyOptional({ enum: TICKET_TYPES, default: 'CORRECTIVE', description: 'PREVENTIVE needs tickets.manage and does not move the asset to IN_REPAIR.' })
  @IsOptional()
  @IsIn(TICKET_TYPES)
  type?: (typeof TICKET_TYPES)[number];
}

export class UpdateTicketBody {
  @ApiPropertyOptional({ enum: TICKET_STATUSES }) @IsOptional() @IsIn(TICKET_STATUSES) status?: (typeof TICKET_STATUSES)[number];
  @ApiPropertyOptional({ nullable: true, description: 'An active user who holds tickets.manage.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() assigneeId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() vendorId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() warrantyClaim?: boolean;
  @ApiPropertyOptional({ nullable: true, maxLength: 80 }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(1, 80) warrantyClaimRef?: string | null;
  @ApiPropertyOptional({ nullable: true, maxLength: 4000 }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(1, 4000) diagnosis?: string | null;
  @ApiPropertyOptional({ example: '12500.00', description: 'Needs assets.cost.read.' }) @IsOptional() @Transform(asString) @IsString() @Matches(MONEY) partsCost?: string;
  @ApiPropertyOptional({ example: '3000.00', description: 'Needs assets.cost.read.' }) @IsOptional() @Transform(asString) @IsString() @Matches(MONEY) labourCost?: string;
  @ApiPropertyOptional({ nullable: true, example: '6.5' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @Transform(asString) @IsString() @Matches(HOURS) downtimeHours?: string | null;
  @ApiPropertyOptional({ description: 'Required when status becomes RESOLVED.', maxLength: 4000 }) @IsOptional() @IsString() @Length(1, 4000) resolution?: string;
  @ApiPropertyOptional({ enum: PRIORITIES }) @IsOptional() @IsIn(PRIORITIES) priority?: (typeof PRIORITIES)[number];
  @ApiPropertyOptional({ description: 'Required when status becomes CANCELLED.', minLength: 10, maxLength: 500 }) @IsOptional() @IsString() @Length(10, 500) cancelReason?: string;
  @ApiPropertyOptional({ enum: ['HOLDER', 'STOCK'], description: 'With status RESOLVED: where the asset goes. Default: the holder when it had one.' })
  @IsOptional()
  @IsIn(['HOLDER', 'STOCK'])
  returnTo?: 'HOLDER' | 'STOCK';
  @ApiPropertyOptional({ enum: WIPE_METHODS, description: 'With returnTo STOCK for a category that requires a data wipe.' })
  @IsOptional()
  @IsIn(WIPE_METHODS)
  dataWipeMethod?: (typeof WIPE_METHODS)[number];
  @ApiPropertyOptional({ description: 'PREVENTIVE tickets only: the technician takes the asset out of service (IN_REPAIR) for the work.' }) @IsOptional() @IsBoolean() assetInRepair?: boolean;
}

export class CloseTicketBody {
  @ApiPropertyOptional({ maxLength: 4000, description: 'Required when the ticket is still IN_PROGRESS or WAITING_VENDOR: it is resolved and closed in one step.' })
  @IsOptional()
  @IsString()
  @Length(1, 4000)
  resolution?: string;
  @ApiPropertyOptional({ enum: ['HOLDER', 'STOCK'] }) @IsOptional() @IsIn(['HOLDER', 'STOCK']) returnTo?: 'HOLDER' | 'STOCK';
  @ApiPropertyOptional({ enum: WIPE_METHODS }) @IsOptional() @IsIn(WIPE_METHODS) dataWipeMethod?: (typeof WIPE_METHODS)[number];
}

export class ReopenTicketBody {
  @ApiProperty({ minLength: 10, maxLength: 500 }) @IsString() @Length(10, 500) reason!: string;
}

export class CancelTicketBody {
  @ApiProperty({ minLength: 10, maxLength: 500 }) @IsString() @Length(10, 500) reason!: string;
}

export class DeclineRetireBody {
  @ApiProperty({ minLength: 10, maxLength: 500, description: 'Why the asset stays in service although retirement was recommended.' }) @IsString() @Length(10, 500) reason!: string;
}

export class IssueLoanerBody {
  @ApiProperty({ description: 'An IN_STOCK asset that is not a pool asset.' }) @IsUUID() assetId!: string;
}

export class ReturnLoanerBody {
  @ApiPropertyOptional({ enum: WIPE_METHODS }) @IsOptional() @IsIn(WIPE_METHODS) dataWipeMethod?: (typeof WIPE_METHODS)[number];
}

export class CommentBody {
  @ApiProperty({ minLength: 1, maxLength: 2000 }) @IsString() @Length(1, 2000) body!: string;
}

export class CreateScheduleBody {
  @ApiPropertyOptional({ description: 'Exactly one of assetId and categoryId.' }) @IsOptional() @IsUUID() assetId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiProperty({ maxLength: 150 }) @IsString() @Length(1, 150) title!: string;
  @ApiPropertyOptional({ maxLength: 4000 }) @IsOptional() @IsString() @Length(1, 4000) checklist?: string;
  @ApiProperty({ minimum: 1, maximum: 3650 }) @IsInt() @Min(1) @Max(3650) intervalDays!: number;
  @ApiProperty({ example: '2027-01-15' }) @IsString() @Matches(DAY) nextDueDate!: string;
  @ApiPropertyOptional({ minimum: 0, maximum: 365, default: 3 }) @IsOptional() @IsInt() @Min(0) @Max(365) leadDays?: number;
  @ApiPropertyOptional({ enum: PRIORITIES, default: 'LOW' }) @IsOptional() @IsIn(PRIORITIES) priority?: (typeof PRIORITIES)[number];
  @ApiPropertyOptional() @IsOptional() @IsUUID() assigneeId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() vendorId?: string;
}

export class UpdateScheduleBody {
  @ApiPropertyOptional({ maxLength: 150 }) @IsOptional() @IsString() @Length(1, 150) title?: string;
  @ApiPropertyOptional({ nullable: true, maxLength: 4000 }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(1, 4000) checklist?: string | null;
  @ApiPropertyOptional({ minimum: 1, maximum: 3650 }) @IsOptional() @IsInt() @Min(1) @Max(3650) intervalDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(DAY) nextDueDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(365) leadDays?: number;
  @ApiPropertyOptional({ enum: PRIORITIES }) @IsOptional() @IsIn(PRIORITIES) priority?: (typeof PRIORITIES)[number];
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() assigneeId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() vendorId?: string | null;
  @ApiPropertyOptional({ description: 'false pauses the schedule, true resumes it.' }) @IsOptional() @IsBoolean() active?: boolean;
}
