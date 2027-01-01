import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsObject, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { ADJUSTMENT_REASONS, COUNT_STATUSES, MOVEMENT_TYPES } from './stock-permissions';

const asString = ({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value);
const QTY = /^\d{1,9}(\.\d{1,3})?$/;
const SIGNED_QTY = /^-?\d{1,9}(\.\d{1,3})?$/;
const MONEY = /^\d{1,12}(\.\d{1,4})?$/;
const QTY_DOC = { example: '12', description: 'Decimal string, up to three places, as a string never a JSON number.' };
export const MAX_LINES = 100;

// ---- stock locations --------------------------------------------------------------------------------------------

export class CreateStockLocationBody {
  @ApiProperty({ maxLength: 100 }) @IsString() @Length(1, 100) name!: string;
  @ApiProperty({ enum: ['STORE', 'PANTRY'] }) @IsIn(['STORE', 'PANTRY']) kind!: 'STORE' | 'PANTRY';
  @ApiProperty({ description: 'The room or floor the stock sits in.' }) @IsUUID() locationId!: string;
  @ApiPropertyOptional({ description: 'A user who answers for the stock.' }) @IsOptional() @IsUUID() responsiblePersonId?: string;
  @ApiPropertyOptional({ maxLength: 100, description: 'Free text, for the office boy who has no account.' }) @IsOptional() @IsString() @Length(1, 100) responsibleName?: string;
}

export class UpdateStockLocationBody {
  @ApiPropertyOptional({ maxLength: 100 }) @IsOptional() @IsString() @Length(1, 100) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() locationId?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() responsiblePersonId?: string | null;
  @ApiPropertyOptional({ nullable: true, maxLength: 100 }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(1, 100) responsibleName?: string | null;
  @ApiPropertyOptional({ description: 'true archives, false restores. Archiving needs a reason and an empty location.' }) @IsOptional() @IsBoolean() archived?: boolean;
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000 }) @IsOptional() @IsString() @Length(10, 1000) reason?: string;
}

// ---- receive, issue, bulk issue, transfer -----------------------------------------------------------------------

export class ReceiveLineBody {
  @ApiProperty() @IsUUID() itemModelId!: string;
  @ApiProperty(QTY_DOC) @Transform(asString) @IsString() @Matches(QTY) quantity!: string;
  @ApiProperty({ enum: ['PACK', 'PIECE'], description: 'PACK is multiplied by the pack size of the item model; stock is kept in pieces.' }) @IsIn(['PACK', 'PIECE']) unit!: 'PACK' | 'PIECE';
  @ApiProperty({ example: '450.00', description: 'Cost of one pack when unit is PACK, of one piece otherwise.' }) @Transform(asString) @IsString() @Matches(MONEY) unitCost!: string;
}

export class ReceiveBody {
  @ApiProperty() @IsUUID() stockLocationId!: string;
  @ApiProperty({ type: [ReceiveLineBody] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_LINES) @ValidateNested({ each: true }) @Type(() => ReceiveLineBody) lines!: ReceiveLineBody[];
  @ApiProperty({ maxLength: 120, description: 'Invoice, delivery note or "opening balance".' }) @IsString() @Length(1, 120) reference!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() vendorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class IssueBody {
  @ApiProperty() @IsUUID() stockLocationId!: string;
  @ApiProperty() @IsUUID() itemModelId!: string;
  @ApiProperty(QTY_DOC) @Transform(asString) @IsString() @Matches(QTY) quantity!: string;
  @ApiPropertyOptional({ description: 'The person who receives the items.' }) @IsOptional() @IsUUID() recipientUserId?: string;
  @ApiPropertyOptional({ description: 'Recipient without an account, for example a department or a visitor.' }) @IsOptional() @IsString() @Length(1, 100) recipientName?: string;
  @ApiPropertyOptional({ description: 'A floor pantry that receives the items, for stock used on a floor. Recorded as the recipient by its name.' })
  @IsOptional()
  @IsUUID()
  recipientStockLocationId?: string;
  @ApiPropertyOptional({ description: 'Needed when none of the three recipient fields is given.' }) @IsOptional() @IsUUID() requestId?: string;
  @ApiPropertyOptional({ maxLength: 120 }) @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class QuantityLineBody {
  @ApiProperty() @IsUUID() itemModelId!: string;
  @ApiProperty(QTY_DOC) @Transform(asString) @IsString() @Matches(QTY) quantity!: string;
}

export class BulkIssueBody {
  @ApiProperty({ description: 'A STORE.' }) @IsUUID() fromStockLocationId!: string;
  @ApiProperty({ description: 'A floor PANTRY.' }) @IsUUID() toPantryId!: string;
  @ApiProperty({ maxLength: 100, description: 'The office boy who takes the stock.' }) @IsString() @Length(1, 100) recipientName!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() recipientUserId?: string;
  @ApiProperty({ type: [QuantityLineBody] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_LINES) @ValidateNested({ each: true }) @Type(() => QuantityLineBody) lines!: QuantityLineBody[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class TransferBody {
  @ApiProperty() @IsUUID() fromStockLocationId!: string;
  @ApiProperty() @IsUUID() toStockLocationId!: string;
  @ApiProperty({ type: [QuantityLineBody] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_LINES) @ValidateNested({ each: true }) @Type(() => QuantityLineBody) lines!: QuantityLineBody[];
  @ApiProperty({ minLength: 3, maxLength: 1000 }) @IsString() @Length(3, 1000) reason!: string;
}

// ---- adjustments, reversal --------------------------------------------------------------------------------------

export class CreateAdjustmentBody {
  @ApiPropertyOptional({
    description: 'Client generated UUID of the adjustment, needed only to attach a proof file before the adjustment exists (upload it with ownerType STOCK_ADJUSTMENT and this id).',
  })
  @IsOptional()
  @IsUUID()
  id?: string;
  @ApiProperty() @IsUUID() stockLocationId!: string;
  @ApiProperty() @IsUUID() itemModelId!: string;
  @ApiProperty({ example: '-4', description: 'Signed quantity in the stock unit. Not 0.' }) @Transform(asString) @IsString() @Matches(SIGNED_QTY) delta!: string;
  @ApiProperty({ enum: ADJUSTMENT_REASONS }) @IsIn(ADJUSTMENT_REASONS) reasonCode!: (typeof ADJUSTMENT_REASONS)[number];
  @ApiProperty({ minLength: 10, maxLength: 1000, description: 'Why. For THEFT it names the report or reference.' }) @IsString() @Length(10, 1000) note!: string;
  @ApiPropertyOptional({ description: 'Proof file, required for EXPIRED and DAMAGED above the approval limits.' }) @IsOptional() @IsUUID() attachmentId?: string;
}

export class DecisionBody {
  @ApiProperty({ enum: ['APPROVE', 'REJECT'] }) @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000, description: 'Required for REJECT.' }) @IsOptional() @IsString() @Length(10, 1000) comment?: string;
}

export class ReverseBody {
  @ApiProperty({ enum: ['RECEIPT_ERROR', 'ISSUE_ERROR'] }) @IsIn(['RECEIPT_ERROR', 'ISSUE_ERROR']) reasonCode!: 'RECEIPT_ERROR' | 'ISSUE_ERROR';
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) note!: string;
}

export class CancelAdjustmentBody {
  @ApiProperty({ minLength: 3, maxLength: 1000 }) @IsString() @Length(3, 1000) reason!: string;
}

// ---- counts -----------------------------------------------------------------------------------------------------

export class CreateCountBody {
  @ApiProperty() @IsUUID() stockLocationId!: string;
  @ApiPropertyOptional({ example: '2026-12', description: 'Month counted, YYYY-MM. Defaults to the current month.' }) @IsOptional() @IsString() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class CountLineBody {
  @ApiProperty() @IsUUID() lineId!: string;
  @ApiProperty({ ...QTY_DOC, description: 'Quantity found. 0 or more.' }) @Transform(asString) @IsString() @Matches(QTY) countedQty!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class PutCountLinesBody {
  @ApiProperty({ type: [CountLineBody] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => CountLineBody) lines!: CountLineBody[];
}

// ---- exports ----------------------------------------------------------------------------------------------------

export class ExportMovementsBody {
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Same filters as the list: type, itemModelId, stockLocationId, actorId, floor, from, to.' })
  @IsOptional()
  @IsObject()
  filter?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsString() sort?: string;
}

export const MOVEMENT_TYPE_LIST = MOVEMENT_TYPES;
export const COUNT_STATUS_LIST = COUNT_STATUSES;
