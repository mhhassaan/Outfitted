import { ApiHideProperty, ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateIf } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMPLOYEE_CODE = /^[A-Za-z0-9-]{3,20}$/;
const PHONE = /^[0-9 +-]{7,20}$/;
export const EMPLOYMENT_TYPES = ['EMPLOYEE', 'INTERN', 'CONTRACTOR', 'CONSULTANT'] as const;
export const USER_STATUSES = ['ACTIVE', 'NOTICE', 'INACTIVE'] as const;

export class CreateUserBody {
  @ApiProperty({ minLength: 2, maxLength: 100 }) @IsString() @Length(2, 100) name!: string;
  @ApiProperty({ maxLength: 254 }) @IsEmail() @MaxLength(254) email!: string;
  @ApiProperty({ example: 'E-1042', description: '3 to 20 letters, digits or hyphen; unique.' }) @IsString() @Matches(EMPLOYEE_CODE) employeeCode!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional({ description: 'An ACTIVE user. Optional only for the CEO and root users.' }) @IsOptional() @IsUUID() managerId?: string;
  @ApiProperty({ description: 'Floor location. Required; independent of the desk.' }) @IsUUID() floorLocationId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() deskLocationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) jobTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(PHONE) phone?: string;
  @ApiProperty({ example: '2026-01-05' }) @IsString() @Matches(DATE) joinedAt!: string;
  @ApiPropertyOptional({ enum: EMPLOYMENT_TYPES, default: 'EMPLOYEE' }) @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
  @ApiPropertyOptional({ description: 'Required on or after joinedAt for INTERN, CONTRACTOR and CONSULTANT.' }) @IsOptional() @IsString() @Matches(DATE) contractEndsAt?: string;
  @ApiPropertyOptional({ type: [String], description: 'Only from a holder of users.manage and only roles that caller may grant; never SYSTEM_ADMIN or SUPER_ADMIN.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  roleIds?: string[];
  /** Accepted and ignored: the server always generates the temporary password (FR-AUTH-027). */
  @ApiHideProperty() @IsOptional() password?: unknown;
}

export class UpdateUserBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(EMPLOYEE_CODE) employeeCode?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() departmentId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'An ACTIVE user other than this one; a cycle is refused.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() managerId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID() floorLocationId?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() deskLocationId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(120) jobTitle?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(PHONE) phone?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(DATE) joinedAt?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(DATE) leftAt?: string | null;
  @ApiPropertyOptional({ enum: ['ACTIVE', 'NOTICE'], description: 'INACTIVE is set through POST /users/{id}/deactivate.' })
  @IsOptional()
  @IsIn(['ACTIVE', 'NOTICE', 'INACTIVE'])
  status?: (typeof USER_STATUSES)[number];
  @ApiPropertyOptional({ enum: EMPLOYMENT_TYPES }) @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(DATE) contractEndsAt?: string | null;
  @ApiPropertyOptional({ type: [String], description: 'Replaces the role set. Same rules as on create; needs users.manage and a reason.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  roleIds?: string[];
  @ApiPropertyOptional({ description: 'Required (10 to 1,000 characters) when roleIds, employmentType or contractEndsAt change.' }) @IsOptional() @IsString() @Length(10, 1000) reason?: string;
}

export class ReasonBody {
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class ListUsersQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ description: 'Search name, employee code or email.' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() floorLocationId?: string;
  @ApiPropertyOptional({ enum: USER_STATUSES }) @IsOptional() @IsIn(USER_STATUSES) status?: (typeof USER_STATUSES)[number];
  @ApiPropertyOptional() @IsOptional() @IsUUID() managerId?: string;
  @ApiPropertyOptional({ description: 'Role code, for example HR.' }) @IsOptional() @IsString() @MaxLength(40) role?: string;
  @ApiPropertyOptional({ enum: EMPLOYMENT_TYPES }) @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @IsString() @Matches(DATE) contractEndingBefore?: string;
  @ApiPropertyOptional({ description: 'true: only locked accounts.' }) @IsOptional() @IsIn(['true', 'false']) locked?: 'true' | 'false';
  @ApiPropertyOptional({ description: 'field:asc|desc, one of name, employeeCode, email, joinedAt, createdAt.' }) @IsOptional() @IsString() sort?: string;
}

export class RoleRef {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
}

export class UserResponse {
  @ApiProperty() id!: string;
  @ApiProperty() employeeCode!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: USER_STATUSES }) status!: string;
  @ApiProperty({ nullable: true }) departmentId!: string | null;
  @ApiProperty({ nullable: true }) managerId!: string | null;
  @ApiProperty() floorLocationId!: string;
  @ApiProperty({ nullable: true }) deskLocationId!: string | null;
  @ApiProperty({ nullable: true }) jobTitle!: string | null;
  @ApiProperty({ nullable: true }) phone!: string | null;
  @ApiProperty({ example: '2026-01-05' }) joinedAt!: string;
  @ApiProperty({ nullable: true }) leftAt!: string | null;
  @ApiProperty({ enum: EMPLOYMENT_TYPES }) employmentType!: string;
  @ApiProperty({ nullable: true }) contractEndsAt!: string | null;
  @ApiProperty({ nullable: true }) lastLoginAt!: string | null;
  @ApiProperty() mustChangePassword!: boolean;
  @ApiProperty() locked!: boolean;
  @ApiProperty({ nullable: true }) lockedUntil!: string | null;
  @ApiProperty({ type: [RoleRef] }) roles!: RoleRef[];
}

export class UserPage {
  @ApiProperty({ type: [UserResponse] }) items!: UserResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class CreatedUserResponse {
  @ApiProperty({ type: UserResponse }) user!: UserResponse;
  @ApiPropertyOptional({ description: 'Shown once. Only present when mail is not delivered to the user.' }) temporaryPassword?: string;
}

export class ResetPasswordResponse {
  @ApiPropertyOptional({ description: 'Shown once, never again and never logged. Absent when the target holds an admin role or mail delivers it.' }) temporaryPassword?: string;
  @ApiProperty({ enum: ['DONE', 'PENDING_CONFIRMATION'] }) status!: string;
  @ApiPropertyOptional({ description: 'Pending admin change id (two-person flow) for SYSTEM_ADMIN and SUPER_ADMIN targets.' }) pendingChangeId?: string;
  @ApiPropertyOptional() expiresAt?: string;
}

export class UnlockBody {
  @ApiProperty({ minLength: 10, maxLength: 1000, description: 'Required: auth.account.unlock is a reason-required action.' }) @IsString() @Length(10, 1000) reason!: string;
}

export class DeactivateBody extends ReasonBody {}
export class RevokeSessionsBody extends ReasonBody {}
export class AdminResetBody extends ReasonBody {}
