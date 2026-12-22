import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { EMPLOYMENT_TYPES, USER_STATUSES } from '../users/users.dto';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const REASON = { min: 10, max: 1000 };

export class ListEmployeesQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ description: 'Search name, employee code or email.' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional({ description: 'The floor field of the employee, never the floor of the desk.' }) @IsOptional() @IsUUID() floorLocationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() managerId?: string;
  @ApiPropertyOptional({ enum: USER_STATUSES }) @IsOptional() @IsIn(USER_STATUSES) status?: (typeof USER_STATUSES)[number];
  @ApiPropertyOptional({ enum: EMPLOYMENT_TYPES }) @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
  @ApiPropertyOptional({ description: 'field:asc|desc, one of name, employeeCode, joinedAt, status.' }) @IsOptional() @IsString() sort?: string;
}

/** Body of `POST /employees/export` and `POST /employees/tree/export` (UI-004): the filters of the screen. */
export class ExportEmployeesBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() floorLocationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() managerId?: string;
  @ApiPropertyOptional({ enum: USER_STATUSES }) @IsOptional() @IsIn(USER_STATUSES) status?: (typeof USER_STATUSES)[number];
  @ApiPropertyOptional({ enum: EMPLOYMENT_TYPES }) @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() sort?: string;
}

export class TreeQuery {
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional({ description: 'Search by name or employee code (nodes that match, with their chain to the root).' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
}

export class ContractsEndingQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ description: 'Contracts ending within this many days (default: setting contract.alertDays, 14, 30 and 60 are typical).' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(366)
  days?: number;
  @ApiPropertyOptional({ enum: ['INTERN', 'CONTRACTOR', 'CONSULTANT'] }) @IsOptional() @IsIn(['INTERN', 'CONTRACTOR', 'CONSULTANT']) employmentType?: 'INTERN' | 'CONTRACTOR' | 'CONSULTANT';
}

export class BulkDepartmentBody {
  @ApiProperty({ type: [String], maxItems: 200 }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID('all', { each: true }) userIds!: string[];
  @ApiProperty() @IsUUID() departmentId!: string;
  @ApiProperty({ minLength: REASON.min, maxLength: REASON.max }) @IsString() @Length(REASON.min, REASON.max) reason!: string;
}

// ---- employee events ------------------------------------------------------------------------------------------------

export const EVENT_TYPES = ['JOINER', 'LEAVER', 'MOVER'] as const;
export const EVENT_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;

export class ListEventsQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ enum: EVENT_TYPES }) @IsOptional() @IsIn(EVENT_TYPES) type?: (typeof EVENT_TYPES)[number];
  @ApiPropertyOptional({ enum: EVENT_STATUSES }) @IsOptional() @IsIn(EVENT_STATUSES) status?: (typeof EVENT_STATUSES)[number];
  @ApiPropertyOptional() @IsOptional() @IsUUID() userId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(DATE) effectiveFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(DATE) effectiveTo?: string;
}

export class CreateEventBody {
  @ApiProperty({ enum: EVENT_TYPES }) @IsIn(EVENT_TYPES) type!: (typeof EVENT_TYPES)[number];
  @ApiProperty() @IsUUID() userId!: string;
  @ApiProperty({ description: 'Start date (JOINER), last working day (LEAVER) or effective date (MOVER).', example: '2026-12-31' }) @IsString() @Matches(DATE) effectiveDate!: string;
  @ApiPropertyOptional({ description: 'JOINER: kit to use instead of the one resolved from the department.' }) @IsOptional() @IsUUID() kitId?: string;
  @ApiPropertyOptional({ description: 'JOINER: required. MOVER: new floor, independent of the desk.' }) @IsOptional() @IsUUID() toFloorLocationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() toDeskLocationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() toDepartmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() toManagerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class PreviewQuery {
  @ApiProperty() @IsUUID() userId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() kitId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() toDepartmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() toDeskLocationId?: string;
}

export class VacantDesksQuery {
  @ApiPropertyOptional({ description: 'Only desks below this floor (or site/building) in the location tree.' }) @IsOptional() @IsUUID() floorLocationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
}

export class CancelEventBody {
  @ApiProperty({ minLength: REASON.min, maxLength: REASON.max }) @IsString() @Length(REASON.min, REASON.max) reason!: string;
}

class ReportMove {
  @ApiProperty() @IsUUID() userId!: string;
  @ApiProperty() @IsUUID() newManagerId!: string;
}
class DepartmentMove {
  @ApiProperty() @IsUUID() departmentId!: string;
  @ApiProperty({ nullable: true }) @ValidateIf((_o, v) => v !== null) @IsUUID() newHeadId!: string | null;
  @ApiPropertyOptional({ description: 'Required (10 to 1,000 characters) when newHeadId is null.' }) @IsOptional() @IsString() @Length(REASON.min, REASON.max) reason?: string;
}
class TicketMove {
  @ApiProperty() @IsUUID() ticketId!: string;
  @ApiProperty() @IsUUID() assigneeId!: string;
}
class LicenseMove {
  @ApiProperty() @IsUUID() licenseId!: string;
  @ApiProperty() @IsUUID() newOwnerId!: string;
}
class StockMove {
  @ApiProperty() @IsUUID() stockLocationId!: string;
  @ApiProperty() @IsUUID() newContactId!: string;
}

export class DepartureReassignBody {
  @ApiPropertyOptional({ type: [ReportMove] }) @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ReportMove) reports?: ReportMove[];
  @ApiPropertyOptional({ description: "Move every open direct report to the leaver's own manager (FR-ASG-045 default)." }) @IsOptional() @IsBoolean() reportsToLeaversManager?: boolean;
  @ApiPropertyOptional({ type: [DepartmentMove] }) @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => DepartmentMove) departments?: DepartmentMove[];
  @ApiPropertyOptional({ type: [TicketMove] }) @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => TicketMove) tickets?: TicketMove[];
  @ApiPropertyOptional({ type: [LicenseMove] }) @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => LicenseMove) licenses?: LicenseMove[];
  @ApiPropertyOptional({ type: [StockMove] }) @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => StockMove) stockContacts?: StockMove[];
  @ApiPropertyOptional({ description: "Active approver who takes the leaver's pending and escalated approval steps." }) @IsOptional() @IsUUID() approvalsTo?: string;
}

// ---- clearance --------------------------------------------------------------------------------------------------------

export const LINE_STATUSES = ['OPEN', 'RETURNED', 'RETURNED_DAMAGED', 'MISSING', 'WAIVED', 'ESCALATED_HR'] as const;

export class PatchClearanceLineBody {
  @ApiProperty({ enum: LINE_STATUSES }) @IsIn(LINE_STATUSES) status!: (typeof LINE_STATUSES)[number];
  @ApiPropertyOptional({ description: 'Required (10 to 1,000 characters) for MISSING, WAIVED, ESCALATED_HR and RETURNED_DAMAGED.' }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @ApiPropertyOptional({ enum: ['CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE'], description: 'Data wipe record (BR-216). Required to return a laptop, Mac, PC, phone or drive in good condition.' })
  @IsOptional()
  @IsIn(['CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE'])
  dataWipeMethod?: 'CLEAR' | 'PURGE' | 'DESTROY' | 'NOT_APPLICABLE';
  @ApiPropertyOptional({ description: 'Who wiped the device. Defaults to the caller.' }) @IsOptional() @IsUUID() wipedById?: string;
  @ApiPropertyOptional({ description: 'When it was wiped. Defaults to now.' }) @IsOptional() @IsString() wipedAt?: string;
}

export class SignoffBody {
  @ApiProperty({ enum: ['IT', 'ADMIN'] }) @IsIn(['IT', 'ADMIN']) side!: 'IT' | 'ADMIN';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ListClearancesQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ enum: ['open', 'cleared', 'all'], default: 'open' }) @IsOptional() @IsIn(['open', 'cleared', 'all']) state?: 'open' | 'cleared' | 'all';
}
