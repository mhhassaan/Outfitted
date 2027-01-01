import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, Matches, ValidateIf, ValidateNested } from 'class-validator';

export const FORM_FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'boolean'] as const;
export const REQUEST_KINDS = ['NEW_ITEM', 'REPLACEMENT', 'RETURN', 'FAULT', 'CONSUMABLE', 'LICENSE', 'LOAN', 'TRANSFER'] as const;
export const MAX_FORM_FIELDS = 20;

export class FormFieldBody {
  @ApiProperty({ description: 'Lower camel case, unique in the form.' }) @IsString() @Matches(/^[a-z][A-Za-z0-9]{0,39}$/) key!: string;
  @ApiProperty({ minLength: 1, maxLength: 100 }) @IsString() @Length(1, 100) label!: string;
  @ApiProperty({ enum: FORM_FIELD_TYPES }) @IsIn(FORM_FIELD_TYPES) type!: (typeof FORM_FIELD_TYPES)[number];
  @ApiPropertyOptional({ type: [String], description: 'Required, at least two, when type is select.' }) @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) options?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() required?: boolean;
}

export class CreateRequestTypeBody {
  @ApiProperty({ description: 'Unique among active types, case-insensitive.' }) @IsString() @Matches(/^[A-Za-z0-9_-]{2,40}$/) code!: string;
  @ApiProperty({ minLength: 2, maxLength: 100 }) @IsString() @Length(2, 100) name!: string;
  @ApiProperty({ enum: REQUEST_KINDS }) @IsIn(REQUEST_KINDS) kind!: (typeof REQUEST_KINDS)[number];
  @ApiPropertyOptional({ enum: ['REQUEST'], description: 'Types raised by users always route through the REQUEST subject.' }) @IsOptional() @IsIn(['REQUEST']) approvalSubject?: 'REQUEST';
  @ApiPropertyOptional({ type: [FormFieldBody] }) @IsOptional() @IsArray() @ArrayMaxSize(MAX_FORM_FIELDS) @ValidateNested({ each: true }) @Type(() => FormFieldBody) formSchema?: FormFieldBody[];
  @ApiProperty() @IsBoolean() requiresApproval!: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() approvalRuleId?: string | null;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() allowUrgent?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @Length(0, 1000) description?: string | null;
}

export class UpdateRequestTypeBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{2,40}$/) code?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100) name?: string;
  @ApiPropertyOptional({ enum: REQUEST_KINDS, description: 'Cannot change once a request uses the type.' }) @IsOptional() @IsIn(REQUEST_KINDS) kind?: (typeof REQUEST_KINDS)[number];
  @ApiPropertyOptional({ type: [FormFieldBody] }) @IsOptional() @IsArray() @ArrayMaxSize(MAX_FORM_FIELDS) @ValidateNested({ each: true }) @Type(() => FormFieldBody) formSchema?: FormFieldBody[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requiresApproval?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() approvalRuleId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowUrgent?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @Length(0, 1000) description?: string | null;
  @ApiPropertyOptional({ description: 'false archives the type, true restores it. Archived types cannot start new requests.' }) @IsOptional() @IsBoolean() active?: boolean;
}

export class RequestTypeResponse {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: REQUEST_KINDS }) kind!: string;
  @ApiProperty() approvalSubject!: string;
  @ApiProperty({ type: [FormFieldBody] }) formSchema!: unknown;
  @ApiProperty() requiresApproval!: boolean;
  @ApiProperty({ nullable: true }) approvalRuleId!: string | null;
  @ApiProperty() allowUrgent!: boolean;
  @ApiProperty({ nullable: true }) description!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ description: 'Requests raised from the type so far.' }) requestCount!: number;
}
