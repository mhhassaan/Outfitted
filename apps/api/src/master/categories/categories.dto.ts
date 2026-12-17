import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CategoryKind } from '@prisma/client';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { ListQueryBase } from '../master.util';

export const CATEGORY_KINDS = Object.values(CategoryKind);

export class CreateCategoryBody {
  @ApiProperty({ minLength: 2, maxLength: 100 }) @IsString() @Length(2, 100) name!: string;
  @ApiProperty({ enum: CATEGORY_KINDS }) @IsIn(CATEGORY_KINDS) kind!: CategoryKind;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
  @ApiPropertyOptional({ nullable: true, minimum: 1, maximum: 600, description: 'Required for kind ASSET.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(600)
  usefulLifeMonths?: number | null;
  @ApiPropertyOptional({ enum: ['STRAIGHT_LINE'] }) @IsOptional() @IsIn(['STRAIGHT_LINE']) depreciationMethod?: 'STRAIGHT_LINE';
  @ApiPropertyOptional({ nullable: true, description: '2 to 6 characters A-Z or 0-9, unique among active categories. Required for kind ASSET.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @Length(2, 6)
  tagPrefix?: string | null;
  @ApiPropertyOptional({ minimum: 0, maximum: 100 }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) salvagePercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requiresDataWipe?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isLoanPoolEligible?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDeskBound?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() managedByRoleId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100000) sortOrder?: number;
}

export class UpdateCategoryBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100) name?: string;
  @ApiPropertyOptional({ enum: CATEGORY_KINDS, description: 'Cannot change once the category has item models or licenses (409 IN_USE).' }) @IsOptional() @IsIn(CATEGORY_KINDS) kind?: CategoryKind;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(1) @Max(600) usefulLifeMonths?: number | null;
  @ApiPropertyOptional({ enum: ['STRAIGHT_LINE'] }) @IsOptional() @IsIn(['STRAIGHT_LINE']) depreciationMethod?: 'STRAIGHT_LINE';
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(2, 6) tagPrefix?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) salvagePercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requiresDataWipe?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isLoanPoolEligible?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDeskBound?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() managedByRoleId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100000) sortOrder?: number;
}

export class ListCategoriesQuery extends ListQueryBase {
  @ApiPropertyOptional({ description: 'true: the nested tree (array) instead of a page.' }) @IsOptional() @IsIn(['true', 'false']) tree?: string;
}

export class CategoryResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ nullable: true }) parentId!: string | null;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: CATEGORY_KINDS }) kind!: string;
  @ApiProperty({ nullable: true }) tagPrefix!: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Omitted (costMasked) without assets.cost.read, reports.finance or settings.manage/read.' }) usefulLifeMonths?: number | null;
  @ApiPropertyOptional() depreciationMethod?: string;
  @ApiPropertyOptional({ example: '10.00' }) salvagePercent?: string;
  @ApiProperty() costMasked!: boolean;
  @ApiProperty() requiresDataWipe!: boolean;
  @ApiProperty() isLoanPoolEligible!: boolean;
  @ApiProperty() isDeskBound!: boolean;
  @ApiProperty({ nullable: true }) managedByRoleId!: string | null;
  @ApiProperty() sortOrder!: number;
  @ApiProperty({ nullable: true }) archivedAt!: string | null;
}

export class CategoryNode extends CategoryResponse {
  @ApiProperty({ type: () => [CategoryNode] }) children!: CategoryNode[];
}

export class CategoryPage {
  @ApiProperty({ type: [CategoryResponse] }) items!: CategoryResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class TagSequenceResponse {
  @ApiProperty() prefix!: string;
  @ApiProperty({ description: 'The next number to be issued, as a string.' }) nextValue!: string;
  @ApiProperty({ nullable: true }) categoryId!: string | null;
}
