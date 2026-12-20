import { Type, Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const numeric = ({ value }: { value: unknown }) => (typeof value === 'string' && /^(?:\d+)(?:\.\d+)?$/.test(value) ? Number(value) : value);
const trimSerials = ({ value }: { value: unknown }) => (Array.isArray(value) ? value.map((s: unknown) => trim({ value: s })) : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const QUANTITY_MAX = 999999999.999;
const MONEY_MAX = 999999999999.99;

export class PostGoodsReceiptLineDto {
  @IsUUID() purchaseOrderLineId!: string;
  @Transform(numeric) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(QUANTITY_MAX) quantityReceived!: number;
  @IsOptional() @Transform(numeric) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(QUANTITY_MAX) quantityRejected?: number;
  @Transform(numeric) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MONEY_MAX) unitCost!: number;
  @IsOptional() @IsArray() @Transform(trimSerials) @ArrayMaxSize(1000) @IsString({ each: true }) @Length(1, 80, { each: true }) serials?: string[];
  @IsOptional() @IsDateString({ strict: true }) @Matches(DATE) warrantyEnd?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsBoolean() inPacks?: boolean;
  @IsOptional() @IsString() @Transform(trim) @Length(1, 300) rejectionReason?: string;
  @IsOptional() @IsString() @Transform(trim) @Length(1, 60) debitNoteRef?: string;
}

export class PostGoodsReceiptDto {
  @IsUUID() purchaseOrderId!: string;
  @IsString() @Transform(trim) @Length(1, 60) invoiceRef!: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(DATE) invoiceDate?: string;
  @IsOptional() @Transform(numeric) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) withholdingTaxRate?: number;
  @IsOptional() @Transform(numeric) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MONEY_MAX) withholdingTaxAmount?: number;
  @IsOptional() @IsUUID() stockLocationId?: string;
  @IsOptional() @IsString() @Transform(trim) @MaxLength(1000) note?: string;
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => PostGoodsReceiptLineDto) lines!: PostGoodsReceiptLineDto[];
}

export class ReverseGoodsReceiptDto {
  @IsString() @Transform(trim) @Length(10, 500) reason!: string;
}

export class CreateVendorReturnLineDto {
  @IsUUID() goodsReceiptLineId!: string;
  @Transform(numeric) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(QUANTITY_MAX) quantity!: number;
  @IsString() @Transform(trim) @Length(1, 300) reason!: string;
}

export class CreateVendorReturnDto {
  @IsOptional() @IsUUID() goodsReceiptId?: string;
  @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => CreateVendorReturnLineDto) lines?: CreateVendorReturnLineDto[];
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() stockLocationId?: string;
  @IsOptional() @IsUUID() itemModelId?: string;
  @IsOptional() @Transform(numeric) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(QUANTITY_MAX) quantity?: number;
  @IsOptional() @IsString() @Transform(trim) @Length(1, 300) reason?: string;
  @IsOptional() @IsString() @Transform(trim) @Length(1, 60) debitNoteRef?: string;
}

const RETURN_TRANSITIONS = ['SENT', 'CREDITED', 'REPLACED', 'CLOSED'] as const;
export class UpdateVendorReturnDto {
  @IsIn(RETURN_TRANSITIONS) status!: (typeof RETURN_TRANSITIONS)[number];
  @IsOptional() @IsString() @Transform(trim) @Length(1, 60) debitNoteRef?: string;
  @IsOptional() @Transform(numeric) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MONEY_MAX) creditAmount?: number;
  @IsOptional() @IsDateString({ strict: true }) sentAt?: string;
  @IsOptional() @IsDateString({ strict: true }) creditedAt?: string;
}
