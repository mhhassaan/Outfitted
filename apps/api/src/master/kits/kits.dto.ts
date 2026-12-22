import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { ListQueryBase } from '../master.util';

export const EMPLOYMENT_TYPES = ['EMPLOYEE', 'INTERN', 'CONTRACTOR', 'CONSULTANT'] as const;

export class KitItemBody {
  @ApiPropertyOptional({ nullable: true, description: 'Exactly one of itemModelId and softwareLicenseId.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() itemModelId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() softwareLicenseId?: string | null;
  @ApiProperty({ minimum: 1, maximum: 99 }) @IsInt() @Min(1) @Max(99) quantity!: number;
  @ApiPropertyOptional({ description: 'Stays with the desk, not the person (BR-066).' }) @IsOptional() @IsBoolean() deskBound?: boolean;
}

export class KitBody {
  @ApiProperty({ minLength: 2, maxLength: 100 }) @IsString() @Length(2, 100) name!: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @Length(0, 1000) description?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Items of the base kit are inherited; an item of this kit replaces the same item of the base.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  baseKitId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() departmentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() roleId?: string | null;
  @ApiProperty() @IsBoolean() preApproved!: boolean;
  @ApiPropertyOptional({ enum: EMPLOYMENT_TYPES, isArray: true, description: 'Defaults to all four.' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(EMPLOYMENT_TYPES, { each: true })
  employmentTypes?: (typeof EMPLOYMENT_TYPES)[number][];
  @ApiProperty({ type: [KitItemBody] }) @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => KitItemBody) items!: KitItemBody[];
}

export class ListKitsQuery extends ListQueryBase {}

export class KitItemResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ nullable: true }) itemModelId!: string | null;
  @ApiProperty({ nullable: true }) softwareLicenseId!: string | null;
  @ApiProperty() name!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty() deskBound!: boolean;
}

export class KitResponse {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true }) description!: string | null;
  @ApiProperty({ nullable: true }) baseKitId!: string | null;
  @ApiProperty({ nullable: true }) baseKitName!: string | null;
  @ApiProperty({ nullable: true }) departmentId!: string | null;
  @ApiProperty({ nullable: true }) departmentName!: string | null;
  @ApiProperty({ nullable: true }) roleId!: string | null;
  @ApiProperty({ nullable: true }) roleName!: string | null;
  @ApiProperty() preApproved!: boolean;
  @ApiProperty({ enum: EMPLOYMENT_TYPES, isArray: true }) employmentTypes!: string[];
  @ApiProperty({ type: [KitItemResponse] }) items!: KitItemResponse[];
  @ApiProperty({ nullable: true }) archivedAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

export class KitPage {
  @ApiProperty({ type: [KitResponse] }) items!: KitResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}
