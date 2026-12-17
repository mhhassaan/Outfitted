import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { ListQueryBase } from '../master.util';

const CODE = /^[A-Za-z0-9_-]{2,20}$/;

export class CreateDepartmentBody {
  @ApiProperty({ minLength: 2, maxLength: 100 }) @IsString() @Length(2, 100) name!: string;
  @ApiPropertyOptional({ description: 'Short unique code; derived from the name when omitted.' }) @IsOptional() @IsString() @Matches(CODE) code?: string;
  @ApiPropertyOptional({ nullable: true, description: 'An ACTIVE user.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() headId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() defaultKitId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isProductTeam?: boolean;
}

export class UpdateDepartmentBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(CODE) code?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() headId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() defaultKitId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isProductTeam?: boolean;
}

export class ListDepartmentsQuery extends ListQueryBase {}

export class BulkDepartmentBody {
  @ApiProperty({ type: [String], maxItems: 200 }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID('all', { each: true }) userIds!: string[];
  @ApiProperty() @IsUUID() departmentId!: string;
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class DepartmentResponse {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true }) headId!: string | null;
  @ApiProperty({ nullable: true }) headName!: string | null;
  @ApiProperty({ nullable: true }) parentId!: string | null;
  @ApiProperty() isProductTeam!: boolean;
  @ApiProperty({ nullable: true }) defaultKitId!: string | null;
  @ApiProperty({ description: 'Users with status ACTIVE or NOTICE in the department.' }) activeUserCount!: number;
  @ApiProperty({ nullable: true }) archivedAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

export class DepartmentPage {
  @ApiProperty({ type: [DepartmentResponse] }) items!: DepartmentResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class BulkDepartmentResponse {
  @ApiProperty() changed!: number;
  @ApiProperty({ description: 'Users already in the department; nothing was written for them.' }) unchanged!: number;
}
