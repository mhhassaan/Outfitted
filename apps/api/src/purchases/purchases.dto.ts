import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';

const money = /^\d{1,12}(\.\d{1,2})?$/;
const percentage = /^\d{1,3}(\.\d{1,2})?$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const stringAmount = ({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value);
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class PurchaseLineBody {
  @ApiPropertyOptional() @IsOptional() @IsUUID() itemModelId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() softwareLicenseId?: string;
  @ApiProperty() @Transform(trimmed) @IsString() @Length(1, 200) description!: string;
  @ApiProperty({ minimum: 1, maximum: 10000 }) @IsInt() @Min(1) @Max(10000) quantity!: number;
  @ApiProperty({ example: '49900.00' }) @Transform(stringAmount) @IsString() @Matches(money) estimatedUnitCost!: string | number;
  @ApiPropertyOptional({ example: '18.00' }) @IsOptional() @Transform(stringAmount) @IsString() @Matches(percentage) taxRate?: string | number;
}

export class CreatePurchaseBody {
  @ApiProperty() @IsUUID() departmentId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() vendorId?: string | null;
  @ApiProperty() @Transform(trimmed) @IsString() @Length(1, 2000) justification!: string;
  @ApiPropertyOptional({ enum: ['PKR'] }) @IsOptional() @IsIn(['PKR']) currency?: string;
  @ApiPropertyOptional({ type: [PurchaseLineBody] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PurchaseLineBody)
  lines?: PurchaseLineBody[];
  @ApiPropertyOptional() @IsOptional() @IsUUID() sourceStockLevelId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() requestId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() sourceRequestLineId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() sourceSoftwareLicenseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() submit?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(trimmed) @IsString() @Length(10, 500) quoteExceptionReason?: string | null;
}

export class UpdatePurchaseBody extends PickType(CreatePurchaseBody, ['vendorId', 'lines', 'quoteExceptionReason'] as const) {
  @ApiPropertyOptional() @IsOptional() @Transform(trimmed) @IsString() @Length(1, 2000) justification?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() selectedQuoteId?: string;
}

export class CreateOrderBody {
  @ApiPropertyOptional() @IsOptional() @IsUUID() vendorId?: string;
}

export class PricedLineBody {
  @ApiProperty() @IsUUID() id!: string;
  @ApiProperty({ example: '49900.00' }) @Transform(stringAmount) @IsString() @Matches(money) unitPrice!: string | number;
  @ApiPropertyOptional({ example: '18.00' }) @IsOptional() @Transform(stringAmount) @IsString() @Matches(percentage) taxRate?: string | number;
}

export class ChangeOrderBody {
  @ApiPropertyOptional({ example: '2026-12-21', nullable: true }) @IsOptional() @Matches(date) expectedDelivery?: string | null;
  @ApiPropertyOptional({ type: [PricedLineBody] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PricedLineBody)
  lines?: PricedLineBody[];
}

export class PurchaseReasonBody {
  @ApiProperty() @Transform(trimmed) @IsString() @Length(10, 1000) reason!: string;
}

export class AddQuoteBody {
  @ApiProperty() @IsUUID() vendorId!: string;
  @ApiProperty() @Transform(trimmed) @IsString() @Length(1, 60) quoteRef!: string;
  @ApiProperty({ example: '100000.00' }) @Transform(stringAmount) @IsString() @Matches(money) amount!: string | number;
  @ApiPropertyOptional({ enum: ['PKR'] }) @IsOptional() @IsIn(['PKR']) currency?: string;
  @ApiPropertyOptional({ example: '2026-12-21' }) @IsOptional() @Matches(date) validUntil?: string;
}
export class SelectQuoteBody {
  @ApiPropertyOptional() @IsOptional() @Transform(trimmed) @IsString() @Length(10, 500) reason?: string;
  @ApiPropertyOptional({ type: [PricedLineBody] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PricedLineBody)
  lines?: PricedLineBody[];
}

export class RemoveQuoteBody {
  @ApiPropertyOptional() @IsOptional() @Transform(trimmed) @IsString() @Length(10, 1000) reason?: string;
}
