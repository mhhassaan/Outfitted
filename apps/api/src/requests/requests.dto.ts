import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { MAX_LINES, MAX_QUANTITY } from './request-rules';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const asString = ({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value);

export class RequestLineBody {
  @ApiPropertyOptional({ description: 'Exactly one of itemModelId, softwareLicenseId and assetId, as the request kind allows.' }) @IsOptional() @IsUUID() itemModelId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() softwareLicenseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() assetId?: string;
  @ApiProperty({ minimum: 1, maximum: MAX_QUANTITY }) @IsInt() @Min(1) @Max(MAX_QUANTITY) quantity!: number;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @ApiPropertyOptional({ description: 'Accepted and ignored: the server sets every line cost (FR-REQ-045).' }) @IsOptional() @Transform(asString) estimatedUnitCost?: unknown;
}

export class CreateRequestBody {
  @ApiProperty() @IsUUID() requestTypeId!: string;
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() urgent?: boolean;
  @ApiPropertyOptional({ minLength: 10, maxLength: 500, description: 'Required when urgent.' }) @IsOptional() @IsString() @Length(10, 500) urgentReason?: string;
  @ApiPropertyOptional({ description: 'Another user: a walk-up request logged by IT, Admin or HR. Needs requests.create.onbehalf.' }) @IsOptional() @IsUUID() requesterId?: string;
  @ApiPropertyOptional({ description: 'Who receives the items. Default: the requester.' }) @IsOptional() @IsUUID() beneficiaryId?: string;
  @ApiPropertyOptional({ description: 'TRANSFER only: the receiving location. Use it instead of a receiving person.' }) @IsOptional() @IsUUID() toLocationId?: string;
  @ApiProperty({ type: [RequestLineBody], minItems: 1, maxItems: MAX_LINES })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => RequestLineBody)
  lines!: RequestLineBody[];
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Extra fields of the request type form.' }) @IsOptional() @IsObject() formData?: Record<string, unknown>;
  @ApiPropertyOptional({ default: false, description: 'true: submit at once, the chain is saved and the request is PENDING_APPROVAL.' }) @IsOptional() @IsBoolean() submit?: boolean;
  @ApiPropertyOptional({ description: 'Accepted and ignored: the server computes the value (FR-REQ-045).' }) @IsOptional() @Transform(asString) estimatedValue?: unknown;
}

export class UpdateRequestBody {
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000 }) @IsOptional() @IsString() @Length(10, 1000) reason?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() urgent?: boolean;
  @ApiPropertyOptional({ nullable: true, minLength: 10, maxLength: 500 }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(10, 500) urgentReason?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() beneficiaryId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'TRANSFER only: the receiving location, or null to remove it.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() toLocationId?:
    string | null;
  @ApiPropertyOptional({ type: [RequestLineBody], description: 'Replaces every line.' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => RequestLineBody)
  lines?: RequestLineBody[];
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() formData?: Record<string, unknown>;
}

export class CancelRequestBody {
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000, description: 'Required (10 to 1,000 characters) when a requests.fulfil holder cancels.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class LineCostBody {
  @ApiProperty({ example: '9500.00', description: 'Decimal string with up to two places, PKR.' }) @Transform(asString) @IsString() @Matches(MONEY) estimatedUnitCost!: string;
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class FulfilLineBody {
  @ApiProperty() @IsUUID() lineId!: string;
  @ApiPropertyOptional({ description: 'The asset handed over (NEW_ITEM, REPLACEMENT), handed on (TRANSFER) or taken back (RETURN).' }) @IsOptional() @IsUUID() assetId?: string;
  @ApiPropertyOptional({ description: 'The license whose seat is given (LICENSE lines may name another license than the line).' }) @IsOptional() @IsUUID() softwareLicenseId?: string;
  @ApiPropertyOptional({ description: 'The store or pantry the consumable is issued from.' }) @IsOptional() @IsUUID() stockLocationId?: string;
  @ApiPropertyOptional({ minimum: 1, description: 'Units to issue; default the quantity still open on the line.' }) @IsOptional() @IsInt() @Min(1) @Max(MAX_QUANTITY) quantity?: number;
  @ApiPropertyOptional({ enum: ['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'MISSING_PARTS'], description: 'Condition on return (RETURN lines). Default GOOD.' })
  @IsOptional()
  @IsIn(['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'MISSING_PARTS'])
  conditionIn?: 'NEW' | 'GOOD' | 'FAIR' | 'DAMAGED' | 'MISSING_PARTS';
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class FulfilBody {
  @ApiProperty({ type: [FulfilLineBody], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => FulfilLineBody)
  lines!: FulfilLineBody[];
  @ApiPropertyOptional({ description: 'Fulfil an urgent request before its approval is final (under Setting urgent.maxValue).' }) @IsOptional() @IsBoolean() urgentBeforeApproval?: boolean;
}

export class ReserveLineBody {
  @ApiProperty({ description: 'The IN_STOCK asset to hold for the line.' }) @IsUUID() assetId!: string;
}

export class CancelLineBody {
  @ApiProperty({ minLength: 10, maxLength: 1000, description: 'Why the line is not fulfilled.' }) @IsString() @Length(10, 1000) note!: string;
}

export class CommentBody {
  @ApiProperty({ minLength: 1, maxLength: 2000 }) @IsString() @Length(1, 2000) body!: string;
}
