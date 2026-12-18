import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateNested } from 'class-validator';

export const SCOPES = ['OWN', 'TEAM', 'ALL'] as const;
export const PENDING_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED', 'EXPIRED'] as const;
export const PENDING_TYPES = ['ROLE', 'PASSWORD_RESET', 'SETTING', 'APPROVAL_RULE'] as const;
const ROLE_CODE = /^[A-Z][A-Z0-9_]{1,39}$/;

export class PermissionGrantDto {
  @ApiProperty({ example: 'assets.read' }) @IsString() @MaxLength(60) code!: string;
  @ApiProperty({ enum: SCOPES, description: 'Must be one of the permission scopesAllowed; ALL where no scope applies.' }) @IsIn(SCOPES) scope!: (typeof SCOPES)[number];
}

export class PermissionResponse {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() description!: string;
  @ApiProperty() module!: string;
  @ApiProperty({ enum: SCOPES, isArray: true }) scopesAllowed!: string[];
  @ApiProperty() supportsScope!: boolean;
  @ApiProperty({ description: 'BR-176: only SUPER_ADMIN may hold it; locked in the role editor.' }) protected!: boolean;
  @ApiProperty({ description: 'SRS 5.5 rule 2: cannot be removed from the last role that grants it to an active user.' }) lastHolderGuarded!: boolean;
}

export class RoleResponse {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true }) description!: string | null;
  @ApiProperty() isSystem!: boolean;
  @ApiProperty() archived!: boolean;
  @ApiProperty({ nullable: true }) archivedAt!: string | null;
  @ApiProperty({ description: 'Users holding the role (any status).' }) userCount!: number;
  @ApiProperty({ type: [PermissionGrantDto] }) permissions!: PermissionGrantDto[];
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

export class RolePage {
  @ApiProperty({ type: [RoleResponse] }) items!: RoleResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class ListRolesQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ description: 'Search code or name.' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ description: 'true: include archived (deactivated) roles.' }) @IsOptional() @IsIn(['true', 'false']) includeArchived?: 'true' | 'false';
}

export class CreateRoleBody {
  @ApiProperty({ minLength: 2, maxLength: 80 }) @IsString() @Length(2, 80) name!: string;
  @ApiPropertyOptional({ description: 'Upper snake case; derived from the name when omitted. Unique among active roles.' }) @IsOptional() @IsString() @Matches(ROLE_CODE) code?: string;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @ApiProperty({ type: [PermissionGrantDto] }) @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => PermissionGrantDto) permissions!: PermissionGrantDto[];
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class UpdateRoleBody {
  @ApiPropertyOptional({ description: 'Not allowed on system roles.' }) @IsOptional() @IsString() @Length(2, 80) name?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @ApiProperty({ type: [PermissionGrantDto], description: 'The complete permission set of the role (replaces the current one).' })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PermissionGrantDto)
  permissions!: PermissionGrantDto[];
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class CloneRoleBody {
  @ApiProperty({ minLength: 2, maxLength: 80 }) @IsString() @Length(2, 80) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(ROLE_CODE) code?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class RoleReasonBody {
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class DeleteRoleQuery {
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class SetUserRolesBody {
  @ApiProperty({ type: [String], description: 'The complete role set of the user. SYSTEM_ADMIN and SUPER_ADMIN additions or removals become pending two-person changes (202).' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  roleIds!: string[];
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class CreateAdminChangeBody {
  @ApiPropertyOptional({ enum: ['ROLE', 'PASSWORD_RESET'], default: 'ROLE' }) @IsOptional() @IsIn(['ROLE', 'PASSWORD_RESET']) changeType?: 'ROLE' | 'PASSWORD_RESET';
  @ApiProperty() @IsUUID() targetUserId!: string;
  @ApiPropertyOptional({ enum: ['SYSTEM_ADMIN', 'SUPER_ADMIN'], description: 'ROLE changes only.' }) @IsOptional() @IsIn(['SYSTEM_ADMIN', 'SUPER_ADMIN']) roleCode?: 'SYSTEM_ADMIN' | 'SUPER_ADMIN';
  @ApiPropertyOptional({ enum: ['GRANT', 'REVOKE'], description: 'ROLE changes only.' }) @IsOptional() @IsIn(['GRANT', 'REVOKE']) change?: 'GRANT' | 'REVOKE';
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class ListAdminChangesQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ enum: PENDING_STATUSES }) @IsOptional() @IsIn(PENDING_STATUSES) status?: (typeof PENDING_STATUSES)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) roleCode?: string;
  @ApiPropertyOptional({ enum: PENDING_TYPES }) @IsOptional() @IsIn(PENDING_TYPES) changeType?: (typeof PENDING_TYPES)[number];
}

export class AdminChangeDecisionBody {
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class TwoPersonInfo {
  @ApiProperty({ description: 'True when the second person was not required (fewer than two eligible people, or the setting is off).' }) skipped!: boolean;
  @ApiPropertyOptional({ enum: ['FEWER_THAN_TWO_ELIGIBLE', 'DISABLED_BY_SETTING'] }) skipReason?: string;
  @ApiPropertyOptional() eligibleCount?: number;
}

export class AdminChangeResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: PENDING_TYPES }) changeType!: string;
  @ApiProperty({ enum: PENDING_STATUSES }) status!: string;
  @ApiProperty() targetUserId!: string;
  @ApiProperty({ nullable: true }) targetName!: string | null;
  @ApiProperty({ nullable: true }) roleCode!: string | null;
  @ApiProperty({ nullable: true, enum: ['GRANT', 'REVOKE'] }) change!: string | null;
  @ApiProperty() reason!: string;
  @ApiProperty() requestedById!: string;
  @ApiProperty({ nullable: true }) requestedByName!: string | null;
  @ApiProperty({ nullable: true }) decidedById!: string | null;
  @ApiProperty({ nullable: true }) decidedAt!: string | null;
  @ApiProperty({ nullable: true }) decisionReason!: string | null;
  @ApiProperty() expiresAt!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ type: TwoPersonInfo }) twoPerson!: TwoPersonInfo;
  @ApiProperty({ nullable: true, description: 'SETTING: key and proposed value. APPROVAL_RULE: operation, ruleId, the proposed rule and the rule before. Never a password.' }) detail!: Record<
    string,
    unknown
  > | null;
}

export class AdminChangePage {
  @ApiProperty({ type: [AdminChangeResponse] }) items!: AdminChangeResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class SetUserRolesResponse {
  @ApiProperty({ description: 'The user with the roles applied so far (ordinary roles are applied at once).' }) user!: Record<string, unknown>;
  @ApiProperty({ type: [AdminChangeResponse], description: 'Admin role changes: PENDING (202) or CONFIRMED when the two-person rule was skipped.' }) adminChanges!: AdminChangeResponse[];
}
