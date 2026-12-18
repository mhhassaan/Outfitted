import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export const ASSET_STATUSES = ['ORDERED', 'IN_STOCK', 'ASSIGNED', 'ON_LOAN', 'IN_REPAIR', 'LOST', 'RETIRED', 'DISPOSED'] as const;
export const ASSET_CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'MISSING_PARTS'] as const;
export const WIPE_METHODS = ['CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE'] as const;
export const RETURN_LINE_STATUSES = ['RETURNED', 'RETURNED_DAMAGED', 'MISSING', 'WAIVED', 'ESCALATED_HR'] as const;
export const LABEL_LAYOUTS = ['A4-3x8', 'ROLL-50x25'] as const;
export const MAX_BULK = 200;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const SERIAL = /^[A-Za-z0-9\-/]{1,80}$/;
const asString = ({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value);

const MONEY_DOC = { example: '125000.00', description: 'Decimal string with up to two places (never a JSON number).' };

export class CreateAssetBody {
  @ApiProperty() @IsUUID() itemModelId!: string;
  @ApiPropertyOptional({ maxLength: 80, description: 'Letters, digits, hyphen, slash. Required when the item model is serialised. Unique per item model.' })
  @IsOptional()
  @IsString()
  @Matches(SERIAL)
  serial?: string;
  @ApiPropertyOptional({ enum: ['ORDERED', 'IN_STOCK'], default: 'IN_STOCK', description: 'Only ORDERED or IN_STOCK may be set on create.' }) @IsOptional() @IsIn(['ORDERED', 'IN_STOCK']) status?:
    'ORDERED' | 'IN_STOCK';
  @ApiPropertyOptional({ enum: ASSET_CONDITIONS, default: 'NEW' }) @IsOptional() @IsIn(ASSET_CONDITIONS) condition?: (typeof ASSET_CONDITIONS)[number];
  @ApiProperty({ description: 'An active location. Where the asset physically is.' }) @IsUUID() locationId!: string;
  @ApiPropertyOptional({ example: '2026-03-01', description: 'Not in the future.' }) @IsOptional() @IsString() @Matches(DATE) purchaseDate?: string;
  @ApiPropertyOptional(MONEY_DOC) @IsOptional() @Transform(asString) @IsString() @Matches(MONEY) purchaseCost?: string;
  @ApiPropertyOptional({ example: 'PKR', default: 'PKR' }) @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() vendorId?: string;
  @ApiPropertyOptional({ maxLength: 60 }) @IsOptional() @IsString() @MaxLength(60) invoiceRef?: string;
  @ApiPropertyOptional({ example: '2029-03-01', description: 'On or after the purchase date.' }) @IsOptional() @IsString() @Matches(DATE) warrantyEnd?: string;
  @ApiPropertyOptional({ ...MONEY_DOC, description: 'Not above the purchase cost. Defaults from the category salvage percent.' })
  @IsOptional()
  @Transform(asString)
  @IsString()
  @Matches(MONEY)
  salvageValue?: string;
  @ApiPropertyOptional({ description: 'Overrides the category useful life.' }) @IsOptional() @IsInt() @Min(1) @Max(600) usefulLifeMonthsOverride?: number;
  @ApiPropertyOptional(MONEY_DOC) @IsOptional() @Transform(asString) @IsString() @Matches(MONEY) taxAmount?: string;
  @ApiPropertyOptional({ example: '2026-03-05', description: 'On or after the purchase date. Set at first assignment when empty.' }) @IsOptional() @IsString() @Matches(DATE) inServiceDate?: string;
  @ApiPropertyOptional({ description: 'Shared loan pool asset. Needs loans.manage and a pool eligible category.' }) @IsOptional() @IsBoolean() isLoanPool?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Validated against the active custom field definitions of the category.' })
  @IsOptional()
  @IsObject()
  customFields?: Record<string, unknown>;
}

export class UpdateAssetBody {
  @ApiPropertyOptional({ nullable: true, maxLength: 80 }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(SERIAL) serial?: string | null;
  @ApiPropertyOptional({ enum: ASSET_CONDITIONS, description: 'A manual condition correction. Needs a reason.' }) @IsOptional() @IsIn(ASSET_CONDITIONS) condition?: (typeof ASSET_CONDITIONS)[number];
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(DATE) purchaseDate?: string | null;
  @ApiPropertyOptional({ ...MONEY_DOC, description: 'Needs assets.cost.read. After one full month of depreciation only Finance (reports.finance) with a reason.' })
  @IsOptional()
  @Transform(asString)
  @IsString()
  @Matches(MONEY)
  purchaseCost?: string;
  @ApiPropertyOptional(MONEY_DOC) @IsOptional() @Transform(asString) @IsString() @Matches(MONEY) taxAmount?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() vendorId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(60) invoiceRef?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(DATE) warrantyEnd?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Matches(DATE) inServiceDate?: string | null;
  @ApiPropertyOptional(MONEY_DOC) @IsOptional() @Transform(asString) @IsString() @Matches(MONEY) salvageValue?: string;
  @ApiPropertyOptional({ nullable: true, description: 'Per asset useful life; needs a reason.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(600)
  usefulLifeMonthsOverride?: number | null;
  @ApiPropertyOptional({ description: 'Needs loans.manage and a pool eligible category; not for an assigned asset.' }) @IsOptional() @IsBoolean() isLoanPool?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(2000) notes?: string | null;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Keys given replace the stored value; null removes a key.' }) @IsOptional() @IsObject() customFields?: Record<
    string,
    unknown
  >;
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000, description: 'Required when the condition, the pool flag, a locked cost field or the useful life override changes.' })
  @IsOptional()
  @IsString()
  @Length(10, 1000)
  reason?: string;
}

export class StatusBody {
  @ApiProperty({ enum: ASSET_STATUSES }) @IsIn(ASSET_STATUSES) toStatus!: (typeof ASSET_STATUSES)[number];
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
  @ApiPropertyOptional({ maxLength: 80, description: 'Police report reference. Required when the loss is a theft.' }) @IsOptional() @IsString() @MaxLength(80) ref?: string;
  @ApiPropertyOptional({ description: 'True when the asset was stolen; then `ref` is required (BR-075).' }) @IsOptional() @IsBoolean() theft?: boolean;
}

export class ReceiveBody {
  @ApiPropertyOptional({ maxLength: 1000, description: 'Optional note; recorded as the reason.' }) @IsOptional() @IsString() @Length(10, 1000) reason?: string;
  @ApiPropertyOptional({ description: 'Store location the asset is received into. Defaults to the current location.' }) @IsOptional() @IsUUID() locationId?: string;
  @ApiPropertyOptional({ maxLength: 80, description: 'Serial captured at receipt (when the asset has none).' }) @IsOptional() @IsString() @Matches(SERIAL) serial?: string;
}

export class MoveBody {
  @ApiProperty({ description: 'Destination: an active location (floor, room or desk).' }) @IsUUID() locationId!: string;
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class BulkMoveBody {
  @ApiProperty({ type: [String], maxItems: MAX_BULK }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_BULK) @IsUUID('all', { each: true }) ids!: string[];
  @ApiProperty() @IsUUID() locationId!: string;
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
  @ApiPropertyOptional({ description: 'Shared by the rows of one scan-to-move session.' }) @IsOptional() @IsUUID() correlationId?: string;
}

export class BulkStatusBody {
  @ApiProperty({ type: [String], maxItems: MAX_BULK }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_BULK) @IsUUID('all', { each: true }) ids!: string[];
  @ApiProperty({ enum: ASSET_STATUSES }) @IsIn(ASSET_STATUSES) toStatus!: (typeof ASSET_STATUSES)[number];
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class ListAssetsQuery {
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional({ default: 25, description: 'At most 100.' }) @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ description: 'Search tag, serial, model name, manufacturer or model number.' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({
    description:
      'field:asc|desc, comma separated. Fields: tag, status, condition, purchaseDate, warrantyEnd, model, location, statusChangedAt, createdAt, updatedAt, purchaseCost (cost readers only).',
  })
  @IsOptional()
  @IsString()
  sort?: string;
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description:
      'filter[status], filter[categoryId], filter[itemModelId], filter[condition], filter[locationId] (a floor or room includes everything below it), filter[holderId], filter[departmentId], filter[floor], ' +
      'filter[warrantyEndBefore] (YYYY-MM-DD), filter[warrantyEndingWithinDays], filter[needsLabel]=true, filter[isLoanPool], filter[disposalPending], filter[createdFrom], filter[createdTo]. Repeat or comma separate values.',
  })
  @IsOptional()
  @IsObject()
  filter?: Record<string, unknown>;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'customFields[key]=value, exact match on a custom field.' }) @IsOptional() @IsObject() customFields?: Record<
    string,
    unknown
  >;
}

/** Body of `POST /assets/export`: the same q, sort and filters as the list (FR-MDS-025, UI-004). */
export class ExportAssetsBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() sort?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() filter?: Record<string, unknown>;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() customFields?: Record<string, unknown>;
}

export class TimelineQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'filter[type]=history,assignment,transfer,loan,ticket,audit (comma separated).' })
  @IsOptional()
  @IsObject()
  filter?: Record<string, unknown>;
}

export class DepreciationQuery {
  @ApiPropertyOptional({ example: '2026-12-31', description: 'Calculate as of this date (default today).' }) @IsOptional() @IsString() @Matches(DATE) asOf?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'Include the month by month schedule.' }) @IsOptional() @IsIn(['true', 'false']) schedule?: 'true' | 'false';
}

export class LabelQuery {
  @ApiPropertyOptional({ enum: ['pdf', 'png', 'json'], default: 'pdf' }) @IsOptional() @IsIn(['pdf', 'png', 'json']) format?: 'pdf' | 'png' | 'json';
  @ApiPropertyOptional({ enum: ['50x25', '30x15', '70x35'], description: 'Label size in millimetres for pdf. Default 50x25.' }) @IsOptional() @IsIn(['50x25', '30x15', '70x35']) size?:
    '50x25' | '30x15' | '70x35';
}

export class LabelsBody {
  @ApiProperty({ type: [String], maxItems: MAX_BULK }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_BULK) @IsUUID('all', { each: true }) ids!: string[];
  @ApiProperty({ enum: LABEL_LAYOUTS }) @IsIn(LABEL_LAYOUTS) layout!: (typeof LABEL_LAYOUTS)[number];
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000, description: 'Required when any selected asset has been printed before (a reprint).' })
  @IsOptional()
  @IsString()
  @Length(10, 1000)
  reprintReason?: string;
}

export class AssignBody {
  @ApiPropertyOptional({ description: 'Exactly one of userId and locationId.' }) @IsOptional() @IsUUID() userId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() locationId?: string;
  @ApiPropertyOptional({ example: '2027-03-01', description: 'Not before today.' }) @IsOptional() @IsString() @Matches(DATE) expectedReturnAt?: string;
  @ApiProperty({ enum: ASSET_CONDITIONS }) @IsIn(ASSET_CONDITIONS) conditionOut!: (typeof ASSET_CONDITIONS)[number];
  @ApiPropertyOptional({ maxLength: 1000, description: 'Why the asset is handed over (FR-ASG-007).' }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() requestId?: string;
}

export class TransferBody {
  @ApiPropertyOptional({ description: 'Exactly one of toUserId and toLocationId.' }) @IsOptional() @IsUUID() toUserId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() toLocationId?: string;
  @ApiProperty({ minLength: 10, maxLength: 500 }) @IsString() @Length(10, 500) reason!: string;
  @ApiPropertyOptional({ enum: ASSET_CONDITIONS, description: 'Condition seen at the hand over; recorded on both assignments.' })
  @IsOptional()
  @IsIn(ASSET_CONDITIONS)
  conditionOut?: (typeof ASSET_CONDITIONS)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(DATE) expectedReturnAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() requestId?: string;
}

export class ReturnBody {
  @ApiProperty({ enum: ASSET_CONDITIONS, description: 'Condition on return. DAMAGED or MISSING_PARTS sends the asset to repair.' })
  @IsIn(ASSET_CONDITIONS)
  conditionIn!: (typeof ASSET_CONDITIONS)[number];
  @ApiPropertyOptional({ enum: RETURN_LINE_STATUSES, default: 'RETURNED', description: 'Return line status. MISSING, WAIVED and ESCALATED_HR need a note of 10+ characters.' })
  @IsOptional()
  @IsIn(RETURN_LINE_STATUSES)
  lineStatus?: (typeof RETURN_LINE_STATUSES)[number];
  @ApiPropertyOptional({ enum: WIPE_METHODS, description: 'Required for categories that require a data wipe.' }) @IsOptional() @IsIn(WIPE_METHODS) dataWipeMethod?: (typeof WIPE_METHODS)[number];
  @ApiPropertyOptional({ description: 'Who wiped the device. Defaults to the caller.' }) @IsOptional() @IsUUID() wipedById?: string;
  @ApiPropertyOptional({ description: 'When it was wiped. Defaults to now.' }) @IsOptional() @IsString() wipedAt?: string;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class RecordWipeBody {
  @ApiProperty({ enum: WIPE_METHODS }) @IsIn(WIPE_METHODS) dataWipeMethod!: (typeof WIPE_METHODS)[number];
  @ApiPropertyOptional() @IsOptional() @IsUUID() wipedById?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() wipedAt?: string;
}

export class VoidBody {
  @ApiProperty({ minLength: 10, maxLength: 1000 }) @IsString() @Length(10, 1000) reason!: string;
}

export class AcknowledgeBody {
  @ApiPropertyOptional({ enum: ASSET_CONDITIONS, description: 'Condition the holder saw on receipt.' }) @IsOptional() @IsIn(ASSET_CONDITIONS) condition?: (typeof ASSET_CONDITIONS)[number];
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ListAuditsQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'filter[status]=OPEN|CLOSED, filter[locationId]' }) @IsOptional() @IsObject() filter?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsString() sort?: string;
}

export class CreateAuditBody {
  @ApiProperty({ description: 'A floor or room.' }) @IsUUID() locationId!: string;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class AuditScanBody {
  @ApiProperty({ example: 'OFT-LAP-00012', maxLength: 20 }) @IsString() @Length(1, 20) tag!: string;
  @ApiPropertyOptional({ description: 'Where the scanner stood (a floor, room or desk).' }) @IsOptional() @IsUUID() scannedLocationId?: string;
  @ApiPropertyOptional({ maxLength: 64, description: 'Client generated id; a repeat returns the first result.' }) @IsOptional() @IsString() @MaxLength(64) clientScanId?: string;
}

// ---- responses (documentation shapes; the services return plain objects) ---------------------------------

export class RefDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
}

export class AssetResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'OFT-LAP-00001' }) tag!: string;
  @ApiProperty({ nullable: true }) serial!: string | null;
  @ApiProperty({ enum: ASSET_STATUSES }) status!: string;
  @ApiProperty({ enum: ASSET_CONDITIONS }) condition!: string;
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'Item model with category: id, name, manufacturer, modelNumber, isSerialised, categoryId, categoryName.' })
  itemModel!: Record<string, unknown>;
  @ApiProperty({ nullable: true, type: 'object', additionalProperties: true, description: 'id, name, type, path' }) location!: Record<string, unknown> | null;
  @ApiProperty({ nullable: true, type: 'object', additionalProperties: true, description: 'id, name, employeeCode, departmentId' }) currentHolder!: Record<string, unknown> | null;
  @ApiProperty() isLoanPool!: boolean;
  @ApiProperty() lossReviewPending!: boolean;
  @ApiProperty() disposalPending!: boolean;
  @ApiProperty({ nullable: true }) pendingDisposalId!: string | null;
  @ApiProperty({ nullable: true, example: '2026-03-01' }) purchaseDate!: string | null;
  @ApiProperty() currency!: string;
  @ApiProperty({ nullable: true, type: 'object', additionalProperties: true }) vendor!: Record<string, unknown> | null;
  @ApiProperty({ nullable: true }) invoiceRef!: string | null;
  @ApiProperty({ nullable: true }) warrantyEnd!: string | null;
  @ApiProperty({ nullable: true }) inServiceDate!: string | null;
  @ApiProperty({ nullable: true }) usefulLifeMonthsOverride!: number | null;
  @ApiProperty({ nullable: true, description: 'Override, else the category (or parent category) life.' }) usefulLifeMonths!: number | null;
  @ApiProperty() statusChangedAt!: string;
  @ApiProperty({ nullable: true }) labelPrintedAt!: string | null;
  @ApiProperty() labelPrintCount!: number;
  @ApiProperty({ description: 'True while the label was never printed.' }) needsLabel!: boolean;
  @ApiProperty({ nullable: true }) notes!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true }) customFields!: Record<string, unknown>;
  @ApiProperty({ description: 'Optimistic lock; send as If-Match on PATCH.' }) version!: number;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty({ description: 'True when cost fields are null because the caller lacks assets.cost.read.' }) costMasked!: boolean;
  @ApiProperty({ nullable: true, example: '125000.00', description: 'Null when costMasked.' }) purchaseCost!: string | null;
  @ApiProperty({ nullable: true }) taxAmount!: string | null;
  @ApiProperty({ nullable: true }) salvageValue!: string | null;
  @ApiProperty({ nullable: true, description: 'Live straight-line book value as of today.' }) bookValue!: string | null;
  @ApiProperty({ nullable: true }) accumulatedDepreciation!: string | null;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Detail only: { recommend, reasons[], totalRepairCost? }' }) repairOrReplace?: Record<string, unknown>;
}

export class AssetPage {
  @ApiProperty({ type: [AssetResponse] }) items!: AssetResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class AssignmentResponse {
  @ApiProperty() id!: string;
  @ApiProperty() assetId!: string;
  @ApiProperty({ nullable: true, type: 'object', additionalProperties: true }) user!: Record<string, unknown> | null;
  @ApiProperty({ nullable: true, type: 'object', additionalProperties: true }) location!: Record<string, unknown> | null;
  @ApiProperty() assignedById!: string;
  @ApiProperty() assignedAt!: string;
  @ApiProperty({ nullable: true }) expectedReturnAt!: string | null;
  @ApiProperty({ nullable: true }) returnedAt!: string | null;
  @ApiProperty({ nullable: true, enum: ['RETURNED', 'TRANSFERRED', 'VOIDED', 'LOST'] }) closeReason!: string | null;
  @ApiProperty({ enum: ['OPEN', 'RETURNED', 'TRANSFERRED', 'VOIDED', 'LOST'], description: 'Derived state (4.5.13).' }) state!: string;
  @ApiProperty() conditionOut!: string;
  @ApiProperty({ nullable: true }) conditionIn!: string | null;
  @ApiProperty({ nullable: true }) dataWipeMethod!: string | null;
  @ApiProperty({ nullable: true }) acknowledgedAt!: string | null;
  @ApiProperty({ nullable: true }) voidedAt!: string | null;
  @ApiProperty({ nullable: true }) note!: string | null;
  @ApiPropertyOptional({ type: [String], description: 'For example RECIPIENT_ON_NOTICE.' }) warnings?: string[];
}

export class AssignmentPage {
  @ApiProperty({ type: [AssignmentResponse] }) items!: AssignmentResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class TimelineItem {
  @ApiProperty({ enum: ['history', 'assignment', 'transfer', 'loan', 'ticket', 'audit'] }) type!: string;
  @ApiProperty() at!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ nullable: true }) actor!: string | null;
  @ApiProperty({ nullable: true }) reason!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true }) data!: Record<string, unknown>;
}

export class TimelinePage {
  @ApiProperty({ type: [TimelineItem] }) items!: TimelineItem[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class DepreciationResponse {
  @ApiProperty() method!: string;
  @ApiProperty({ nullable: true }) usefulLifeMonths!: number | null;
  @ApiProperty() monthsInService!: number;
  @ApiProperty() purchaseCost!: string;
  @ApiProperty() salvageValue!: string;
  @ApiProperty() monthlyCharge!: string;
  @ApiProperty() accumulated!: string;
  @ApiProperty() bookValue!: string;
  @ApiProperty() asOf!: string;
  @ApiPropertyOptional({ type: 'array', items: { type: 'object', additionalProperties: true } }) schedule?: Record<string, unknown>[];
}

export class BulkResultResponse {
  @ApiProperty({ description: 'Number of assets moved or changed.' }) count!: number;
  @ApiProperty({ type: [String] }) ids!: string[];
  @ApiProperty() correlationId!: string;
}

export class LabelDataResponse {
  @ApiProperty() tag!: string;
  @ApiProperty({ example: '/scan?tag=OFT-LAP-00001' }) url!: string;
  @ApiProperty({ description: 'data: URL of the PNG QR code.' }) qrDataUrl!: string;
  @ApiProperty() modelName!: string;
  @ApiProperty({ nullable: true }) locationName!: string | null;
  @ApiProperty({ nullable: true }) labelPrintedAt!: string | null;
  @ApiProperty() labelPrintCount!: number;
}

export class AssetAuditResponse {
  @ApiProperty() id!: string;
  @ApiProperty() locationId!: string;
  @ApiProperty({ enum: ['OPEN', 'CLOSED'] }) status!: string;
  @ApiProperty() startedById!: string;
  @ApiProperty() startedAt!: string;
  @ApiProperty({ nullable: true }) closedAt!: string | null;
  @ApiProperty() expectedCount!: number;
  @ApiProperty() countedCount!: number;
  @ApiProperty() foundCount!: number;
  @ApiProperty({ nullable: true, example: '98.50', description: 'found / counted * 100, set at close.' }) accuracyPercent!: string | null;
  @ApiProperty({ nullable: true }) note!: string | null;
  @ApiPropertyOptional({ type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Detail only.' }) scans?: Record<string, unknown>[];
  @ApiPropertyOptional({ type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Detail: expected assets with no scan.' }) missing?: Record<string, unknown>[];
  @ApiPropertyOptional({ type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Detail: scanned in the wrong place.' }) wrongPlace?: Record<string, unknown>[];
  @ApiPropertyOptional({ type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Detail: tags not in the register.' }) unregistered?: Record<string, unknown>[];
}

export class AssetAuditPage {
  @ApiProperty({ type: [AssetAuditResponse] }) items!: AssetAuditResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class MyItemsResponse {
  @ApiProperty({ type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Assets the caller holds, with the open assignment and needsAcknowledgement.' }) assets!: Record<
    string,
    unknown
  >[];
  @ApiProperty({ type: 'array', items: { type: 'object', additionalProperties: true } }) loans!: Record<string, unknown>[];
  @ApiProperty({ type: 'array', items: { type: 'object', additionalProperties: true }, description: 'License seats (filled by the licenses module).' }) seats!: Record<string, unknown>[];
  @ApiProperty() pendingAcknowledgements!: number;
}

export class ReturnReceiptResponse {
  @ApiProperty({ type: AssignmentResponse }) assignment!: AssignmentResponse;
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'Return receipt: tag, model, holder, condition out and in, line status, wipe record, received by, time.' }) receipt!: Record<
    string,
    unknown
  >;
  @ApiProperty({ nullable: true, description: 'The corrective maintenance ticket opened for a damaged return.' }) ticketId!: string | null;
  @ApiProperty() needsWipe!: boolean;
}
