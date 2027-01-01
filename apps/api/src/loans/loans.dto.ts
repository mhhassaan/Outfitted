import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OmitType } from '@nestjs/swagger';
import { ReportLossBody } from '../disposals/disposals.dto';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { CONDITIONS, DATA_WIPE_METHODS } from './loans-permissions';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_DOC = { example: '2026-12-28', description: 'Calendar date, YYYY-MM-DD.' };

export class CheckoutBody {
  @ApiProperty() @IsUUID() assetId!: string;
  @ApiProperty() @IsUUID() borrowerId!: string;
  @ApiPropertyOptional({ ...DATE_DOC, description: 'Due date. Defaults to the loan period (Setting loan.periodWorkingDays) in working days; at most twice that.' })
  @IsOptional()
  @Matches(DATE)
  dueAt?: string;
  @ApiProperty({ enum: CONDITIONS }) @IsIn(CONDITIONS) conditionOut!: (typeof CONDITIONS)[number];
  @ApiPropertyOptional() @IsOptional() @IsUUID() requestId?: string;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class ExtendBody {
  @ApiProperty({ minLength: 10, maxLength: 500 })
  @IsNotEmpty({ message: 'A reason is required' })
  @IsString({ message: 'A reason must be text' })
  @Length(10, 500, { message: 'A reason must be 10 to 500 characters' })
  reason!: string;
}

export class AcknowledgeLoanBody {
  @ApiPropertyOptional({ enum: CONDITIONS, description: 'The condition the borrower sees on receipt (BR-044).' }) @IsOptional() @IsIn(CONDITIONS) condition?: (typeof CONDITIONS)[number];
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class ReturnLoanBody {
  @ApiProperty({ enum: CONDITIONS }) @IsIn(CONDITIONS) conditionIn!: (typeof CONDITIONS)[number];
  @ApiPropertyOptional({ enum: ['RETURNED', 'RETURNED_DAMAGED'], default: 'RETURNED' }) @IsOptional() @IsIn(['RETURNED', 'RETURNED_DAMAGED']) lineStatus?: 'RETURNED' | 'RETURNED_DAMAGED';
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @ApiPropertyOptional({ enum: DATA_WIPE_METHODS, description: 'Required for a category that needs a data wipe, unless the device is damaged (BR-043, BR-216).' })
  @IsOptional()
  @IsIn(DATA_WIPE_METHODS)
  dataWipeMethod?: (typeof DATA_WIPE_METHODS)[number];
  @ApiPropertyOptional({ description: 'When the wipe was done. Defaults to now.' }) @IsOptional() @IsString() wipedAt?: string;
  @ApiPropertyOptional({ description: 'Who wiped the device. Defaults to the person recording the return.' }) @IsOptional() @IsUUID() wipedById?: string;
}

export class RecordLoanWipeBody {
  @ApiProperty({ enum: DATA_WIPE_METHODS }) @IsIn(DATA_WIPE_METHODS) dataWipeMethod!: (typeof DATA_WIPE_METHODS)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() wipedAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() wipedById?: string;
}

export class MarkLostBody {
  @ApiProperty({ minLength: 10, maxLength: 500 }) @IsString() @Length(10, 500) reason!: string;
}

export class ResolveLostBody extends OmitType(ReportLossBody, ['reason'] as const) {
  @ApiProperty({ enum: ['FOUND', 'WRITE_OFF'] }) @IsIn(['FOUND', 'WRITE_OFF']) outcome!: 'FOUND' | 'WRITE_OFF';
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) note!: string;
  @ApiPropertyOptional({ enum: CONDITIONS, description: 'FOUND only: condition of the device when it is back. Defaults to its last recorded condition.' })
  @IsOptional()
  @IsIn(CONDITIONS)
  conditionIn?: (typeof CONDITIONS)[number];
}

export class CreateReservationBody {
  @ApiProperty({ description: 'Any free pool asset of this item model satisfies the reservation.' }) @IsUUID() itemModelId!: string;
  @ApiPropertyOptional({ ...DATE_DOC, description: 'Start of the wanted period; a future date books the item for later.' }) @IsOptional() @Matches(DATE) neededFrom?: string;
  @ApiPropertyOptional(DATE_DOC) @IsOptional() @Matches(DATE) neededUntil?: string;
  @ApiPropertyOptional({ description: 'Queue for someone else (loans.manage only). Defaults to the caller.' }) @IsOptional() @IsUUID() userId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() requestId?: string;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class CancelReservationBody {
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class FulfilReservationBody {
  @ApiProperty({ description: 'The pool asset handed over. For an OFFERED reservation it must be the asset held for the borrower.' }) @IsUUID() assetId!: string;
  @ApiPropertyOptional({ enum: CONDITIONS, description: 'Condition at handover. Defaults to the last recorded condition of the asset.' })
  @IsOptional()
  @IsIn(CONDITIONS)
  conditionOut?: (typeof CONDITIONS)[number];
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class RunLoanJobBody {
  @ApiPropertyOptional({ example: '2026-12-21', description: 'Business day to run for. Refused for loan-ladder (destructive job); development, test and demo only for reservation-expiry.' })
  @IsOptional()
  @IsString()
  @Matches(DATE)
  asOf?: string;
}
