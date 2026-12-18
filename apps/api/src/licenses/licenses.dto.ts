import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { BILLING_CYCLES, LICENSE_TYPES } from './license-permissions';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const RATE = /^\d{1,6}(\.\d{1,6})?$/;
const asString = ({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value);
const MONEY_DOC = { example: '100.00', description: 'Decimal string with up to two places.' };

export class CreateLicenseBody {
  @ApiProperty({ maxLength: 120, description: 'Product name, for example "Jira".' }) @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @ApiProperty() @IsUUID() categoryId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() vendorId?: string;
  @ApiProperty({ enum: LICENSE_TYPES }) @IsIn(LICENSE_TYPES) licenseType!: (typeof LICENSE_TYPES)[number];
  @ApiProperty({ minimum: 0 }) @IsInt() @Min(0) seatsBought!: number;
  @ApiProperty(MONEY_DOC) @Transform(asString) @IsString() @Matches(MONEY) costPerSeat!: string;
  @ApiProperty({ enum: ['PKR', 'USD'] }) @IsIn(['PKR', 'USD']) currency!: 'PKR' | 'USD';
  @ApiPropertyOptional({ example: '280.000000', description: 'USD to PKR. Defaults to Setting fx.usdToPkr for a USD license.' })
  @IsOptional()
  @Transform(asString)
  @IsString()
  @Matches(RATE)
  exchangeRateToPkr?: string;
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Date of the rate. Defaults to today.' }) @IsOptional() @IsString() @Matches(DATE) exchangeRateDate?: string;
  @ApiProperty({ enum: BILLING_CYCLES }) @IsIn(BILLING_CYCLES) billingCycle!: (typeof BILLING_CYCLES)[number];
  @ApiProperty({ example: '2026-01-01' }) @IsString() @Matches(DATE) startDate!: string;
  @ApiPropertyOptional({ example: '2027-01-01', description: 'Required unless the billing cycle is ONE_TIME.' }) @IsOptional() @IsString() @Matches(DATE) renewalDate?: string;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() autoRenew?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerId?: string;
  @ApiPropertyOptional({ description: 'Defaults to the department of the owner.' }) @IsOptional() @IsUUID() costDepartmentId?: string;
  @ApiPropertyOptional({ maxLength: 150, description: 'A label such as "it-admin@company.com". Never a password or key.' }) @IsOptional() @IsString() @MaxLength(150) adminAccount?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() customFields?: Record<string, unknown>;
}

export class UpdateLicenseBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() vendorId?: string | null;
  @ApiPropertyOptional({ enum: LICENSE_TYPES }) @IsOptional() @IsIn(LICENSE_TYPES) licenseType?: (typeof LICENSE_TYPES)[number];
  @ApiPropertyOptional({ description: 'Cannot go below the seats assigned (FR-LIC-012).' }) @IsOptional() @IsInt() @Min(0) seatsBought?: number;
  @ApiPropertyOptional(MONEY_DOC) @IsOptional() @Transform(asString) @IsString() @Matches(MONEY) costPerSeat?: string;
  @ApiPropertyOptional({ enum: ['PKR', 'USD'] }) @IsOptional() @IsIn(['PKR', 'USD']) currency?: 'PKR' | 'USD';
  @ApiPropertyOptional() @IsOptional() @Transform(asString) @IsString() @Matches(RATE) exchangeRateToPkr?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(DATE) exchangeRateDate?: string;
  @ApiPropertyOptional({ enum: BILLING_CYCLES }) @IsOptional() @IsIn(BILLING_CYCLES) billingCycle?: (typeof BILLING_CYCLES)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(DATE) startDate?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(DATE) renewalDate?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoRenew?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() ownerId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() costDepartmentId?: string | null;
  @ApiPropertyOptional({ nullable: true, maxLength: 150 }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(150) adminAccount?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(2000) notes?: string | null;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() customFields?: Record<string, unknown>;
  @ApiPropertyOptional({ description: 'Why a cost, rate or seat count was changed (10 to 1,000 characters).' }) @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}

export class ReasonBody {
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @MinLength(10) @MaxLength(1000) reason!: string;
}

export class AssignSeatBody {
  @ApiPropertyOptional({ description: 'The person who gets the seat. Give this or departmentId.' }) @IsOptional() @IsUUID() userId?: string;
  @ApiPropertyOptional({ description: 'A team (department) for a server or shared account (FR-LIC-010).' }) @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() requestId?: string;
  @ApiPropertyOptional({ description: 'IT already granted access in the vendor console.' }) @IsOptional() @IsBoolean() accessGranted?: boolean;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RevokeSeatBody {
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @MinLength(10) @MaxLength(1000) reason!: string;
  @ApiPropertyOptional({ description: 'IT already removed access in the vendor console.' }) @IsOptional() @IsBoolean() accessRemoved?: boolean;
}

export class ConfirmAccessBody {
  @ApiProperty({ enum: ['GRANTED', 'REVOKED'] }) @IsIn(['GRANTED', 'REVOKED']) confirmedAction!: 'GRANTED' | 'REVOKED';
}

export class SeatLastUsedBody {
  @ApiProperty({ example: '2026-12-10', description: 'Day the seat was last used. Not in the future.' }) @IsString() @Matches(DATE) lastUsedAt!: string;
}

export class ReclaimNoticeBody {
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ReclaimReplyBody {
  @ApiProperty({ enum: [true] }) @IsBoolean() stillNeeded!: boolean;
  @ApiPropertyOptional({ maxLength: 300 }) @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class BulkReclaimNoticeBody {
  @ApiProperty({ type: [String], description: 'Seat ids, at most 200.' }) @IsUUID('all', { each: true }) seatIds!: string[];
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RenewBody {
  @ApiProperty({ example: '2027-01-01', description: 'After the current renewal date.' }) @IsString() @Matches(DATE) newRenewalDate!: string;
  @ApiPropertyOptional({ description: 'Not below the seats assigned.' }) @IsOptional() @IsInt() @Min(0) seatsBought?: number;
  @ApiPropertyOptional(MONEY_DOC) @IsOptional() @Transform(asString) @IsString() @Matches(MONEY) costPerSeat?: string;
  @ApiPropertyOptional({ description: 'USD to PKR. Defaults to Setting fx.usdToPkr for a USD license.' }) @IsOptional() @Transform(asString) @IsString() @Matches(RATE) exchangeRateToPkr?: string;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class CancelRenewalBody {
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @MinLength(10) @MaxLength(1000) reason!: string;
}

export class ExportLicensesBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() sort?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() filter?: Record<string, unknown>;
}

export class RunJobBody {
  @ApiPropertyOptional({ example: '2026-12-21', description: 'Run as if today were this date (development, test and demo only).' }) @IsOptional() @IsString() @Matches(DATE) asOf?: string;
}
