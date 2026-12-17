import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsOptional, IsString, Length, Matches, MaxLength, ValidateIf } from 'class-validator';
import { ListQueryBase } from '../master.util';

export const VENDOR_PHONE_RE = /^[0-9 +-]{7,20}$/;
const RATE = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;

export class CreateVendorBody {
  @ApiProperty({ minLength: 2, maxLength: 150 }) @IsString() @Length(2, 150) name!: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(100) contactName?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Digits, spaces, plus and hyphen; 7 to 20 characters.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @Matches(VENDOR_PHONE_RE)
  phone?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsEmail() @MaxLength(150) email?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(1000) address?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'NTN' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(30) taxNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(30) strn?: string | null;
  @ApiPropertyOptional({ example: '4.50', description: 'Withholding rate percent, 0 to 100.' }) @IsOptional() @Matches(RATE) withholdingRate?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(100) paymentTerms?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isRepairShop?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(2000) notes?: string | null;
}

export class UpdateVendorBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 150) name?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(100) contactName?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(VENDOR_PHONE_RE) phone?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsEmail() @MaxLength(150) email?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(1000) address?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(30) taxNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(30) strn?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(RATE) withholdingRate?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(100) paymentTerms?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isRepairShop?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(2000) notes?: string | null;
}

export class ListVendorsQuery extends ListQueryBase {}

export class VendorResponse {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() isRepairShop!: boolean;
  @ApiProperty({ description: 'True when the contact and tax fields below are omitted (needs purchases.read or vendors.manage).' }) contactMasked!: boolean;
  @ApiPropertyOptional({ nullable: true }) contactName?: string | null;
  @ApiPropertyOptional({ nullable: true }) phone?: string | null;
  @ApiPropertyOptional({ nullable: true }) email?: string | null;
  @ApiPropertyOptional({ nullable: true }) address?: string | null;
  @ApiPropertyOptional({ nullable: true }) taxNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) strn?: string | null;
  @ApiPropertyOptional({ example: '0.00' }) withholdingRate?: string;
  @ApiPropertyOptional({ nullable: true }) paymentTerms?: string | null;
  @ApiPropertyOptional({ nullable: true }) notes?: string | null;
  @ApiProperty({ nullable: true }) archivedAt!: string | null;
}

export class VendorPage {
  @ApiProperty({ type: [VendorResponse] }) items!: VendorResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}
