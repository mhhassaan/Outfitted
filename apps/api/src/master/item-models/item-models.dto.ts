import type { ItemModelPrice } from './item-model-price-history';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ListQueryBase } from '../master.util';

export class CreateItemModelBody {
  @ApiProperty() @IsUUID() categoryId!: string;
  @ApiPropertyOptional({ nullable: true, maxLength: 80 }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(80) manufacturer?: string | null;
  @ApiProperty({ minLength: 2, maxLength: 150 }) @IsString() @Length(2, 150) name!: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(60) modelNumber?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Unique among active models.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(60) sku?: string | null;
  @ApiPropertyOptional({ default: 'pcs' }) @IsOptional() @IsString() @Length(1, 20) unit?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isSerialised?: boolean;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() specs?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isRequestable?: boolean;
  @ApiPropertyOptional({ nullable: true, description: 'Consumable categories only; integer 0 to 1,000,000.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  reorderPoint?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Consumable categories only.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(0) @Max(1_000_000) reorderQuantity?:
    number | null;
  @ApiPropertyOptional({ nullable: true, example: '125000.00', description: 'Decimal string or number, two places.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Matches(/^\d{1,12}(\.\d{1,2})?$/)
  defaultUnitCost?: string | null;
  @ApiPropertyOptional({ minimum: 1 }) @IsOptional() @IsInt() @Min(1) @Max(100000) packSize?: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(20) purchaseUnit?: string | null;
  @ApiPropertyOptional({ example: 'PKR' }) @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() preferredVendorId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isLoanPoolModel?: boolean;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Validated against the category custom field definitions (target ITEM_MODEL).' })
  @IsOptional()
  @IsObject()
  customFields?: Record<string, unknown>;
}

export class UpdateItemModelBody {
  @ApiPropertyOptional({ description: 'Refused (409 IN_USE) once assets or stock exist for the model.' }) @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(80) manufacturer?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 150) name?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(60) modelNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(60) sku?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 20) unit?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isSerialised?: boolean;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() specs?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isRequestable?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(0) @Max(1_000_000) reorderPoint?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(0) @Max(1_000_000) reorderQuantity?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @Matches(/^\d{1,12}(\.\d{1,2})?$/) defaultUnitCost?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100000) packSize?: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(20) purchaseUnit?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() preferredVendorId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isLoanPoolModel?: boolean;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() customFields?: Record<string, unknown>;
}

export class ListItemModelsQuery extends ListQueryBase {}

export class CatalogueQuery extends ListQueryBase {}

export class ItemModelResponse {
  @ApiProperty() id!: string;
  @ApiProperty() categoryId!: string;
  @ApiProperty({ nullable: true }) categoryName!: string | null;
  @ApiProperty({ nullable: true }) categoryKind!: string | null;
  @ApiProperty({ nullable: true }) manufacturer!: string | null;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true }) modelNumber!: string | null;
  @ApiProperty({ nullable: true }) sku!: string | null;
  @ApiProperty() unit!: string;
  @ApiProperty() isSerialised!: boolean;
  @ApiProperty({ type: 'object', additionalProperties: true }) specs!: Record<string, unknown>;
  @ApiProperty() isRequestable!: boolean;
  @ApiProperty({ nullable: true }) reorderPoint!: number | null;
  @ApiProperty({ nullable: true }) reorderQuantity!: number | null;
  @ApiPropertyOptional({ nullable: true, example: '125000.00', description: 'Cost fields are omitted (costMasked) without assets.cost.read, reports.finance, purchases.read or catalogue.manage.' })
  defaultUnitCost?: string | null;
  @ApiPropertyOptional({ nullable: true }) lastUnitPrice?: string | null;
  @ApiPropertyOptional({ nullable: true }) lastUnitPriceAt?: string | null;
  @ApiPropertyOptional({ type: [Object] }) previousUnitPrices?: ItemModelPrice[];
  @ApiPropertyOptional({
    nullable: true,
    type: 'object',
    additionalProperties: true,
    description: 'FR-AST-005: set on a single item model when its category kind does not fit a serial number or the asset threshold.',
  })
  kindSuggestion?: { suggestedKind: 'ASSET' | 'CONSUMABLE'; message: string } | null;
  @ApiProperty() costMasked!: boolean;
  @ApiProperty() packSize!: number;
  @ApiProperty({ nullable: true }) purchaseUnit!: string | null;
  @ApiProperty() currency!: string;
  @ApiProperty({ nullable: true }) preferredVendorId!: string | null;
  @ApiProperty() isLoanPoolModel!: boolean;
  @ApiProperty({ type: 'object', additionalProperties: true }) customFields!: Record<string, unknown>;
  @ApiProperty({ nullable: true }) archivedAt!: string | null;
}

export class ItemModelPage {
  @ApiProperty({ type: [ItemModelResponse] }) items!: ItemModelResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class CatalogueItem {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true }) manufacturer!: string | null;
  @ApiProperty({ nullable: true }) modelNumber!: string | null;
  @ApiProperty() unit!: string;
  @ApiProperty() isSerialised!: boolean;
  @ApiProperty() categoryId!: string;
  @ApiProperty() categoryName!: string;
  @ApiProperty() categoryKind!: string;
  @ApiProperty({ type: 'object', additionalProperties: true }) specs!: Record<string, unknown>;
}

export class CataloguePage {
  @ApiProperty({ type: [CatalogueItem] }) items!: CatalogueItem[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}
