import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CustomFieldTarget, CustomFieldType } from '@prisma/client';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ListQueryBase } from '../master.util';

export const FIELD_TYPES = Object.values(CustomFieldType);
export const FIELD_TARGETS = Object.values(CustomFieldTarget);
export const FIELD_KEY_RE = /^[a-z][a-z0-9_]{1,39}$/;

export class CreateCustomFieldBody {
  @ApiProperty() @IsUUID() categoryId!: string;
  @ApiPropertyOptional({ enum: FIELD_TARGETS, default: 'ASSET' }) @IsOptional() @IsIn(FIELD_TARGETS) target?: CustomFieldTarget;
  @ApiProperty({ description: 'Lowercase letters, digits, underscore; 2 to 40 characters; unique in the category and its parents and children.' }) @IsString() @Matches(FIELD_KEY_RE) key!: string;
  @ApiProperty({ maxLength: 80 }) @IsString() @Length(1, 80) label!: string;
  @ApiProperty({ enum: FIELD_TYPES }) @IsIn(FIELD_TYPES) type!: CustomFieldType;
  @ApiPropertyOptional({ type: [String], description: 'DROPDOWN only: 1 to 50 options of 1 to 60 characters, unique.' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  options?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() required?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(200) helpText?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100000) sortOrder?: number;
}

export class UpdateCustomFieldBody {
  @ApiPropertyOptional({ description: 'Immutable once values exist (409).' }) @IsOptional() @IsString() @Matches(FIELD_KEY_RE) key?: string;
  @ApiPropertyOptional({ enum: FIELD_TYPES, description: 'Immutable once values exist (409 CONFLICT; archive instead).' }) @IsOptional() @IsIn(FIELD_TYPES) type?: CustomFieldType;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 80) label?: string;
  @ApiPropertyOptional({ type: [String], description: 'Options in use by saved values cannot be removed; adding is allowed.' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  options?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() required?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(200) helpText?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100000) sortOrder?: number;
}

export class ListCustomFieldsQuery extends ListQueryBase {}

export class EffectiveFieldsQuery {
  @ApiProperty() @IsUUID() categoryId!: string;
  @ApiPropertyOptional({ enum: FIELD_TARGETS, default: 'ASSET' }) @IsOptional() @IsIn(FIELD_TARGETS) target?: CustomFieldTarget;
}

export class CustomFieldResponse {
  @ApiProperty() id!: string;
  @ApiProperty() categoryId!: string;
  @ApiProperty({ enum: FIELD_TARGETS }) target!: string;
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: FIELD_TYPES }) type!: string;
  @ApiProperty({ type: [String], nullable: true }) options!: string[] | null;
  @ApiProperty() required!: boolean;
  @ApiProperty({ nullable: true }) helpText!: string | null;
  @ApiProperty() sortOrder!: number;
  @ApiProperty({ nullable: true }) archivedAt!: string | null;
}

export class EffectiveFieldResponse extends CustomFieldResponse {
  @ApiProperty({ description: 'True when defined on a parent category.' }) inherited!: boolean;
}

export class CustomFieldPage {
  @ApiProperty({ type: [CustomFieldResponse] }) items!: CustomFieldResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}
