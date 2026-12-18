import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { APPROVAL_SUBJECTS, APPROVER_TYPES, MAX_PRIORITY, MAX_RULE_STEPS, POSITION_KEYS } from './approval-rule-shape';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const asString = ({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value);

export class RuleStepBody {
  @ApiPropertyOptional({ minimum: 1, description: 'Position of the step. Steps may omit it (array order is used); when given they must run 1, 2, 3 without a gap.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  stepOrder?: number;
  @ApiProperty({ enum: APPROVER_TYPES }) @IsIn(APPROVER_TYPES) approverType!: (typeof APPROVER_TYPES)[number];
  @ApiPropertyOptional({ nullable: true, description: 'ROLE steps: the role whose holders may decide.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() roleId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'USER steps: the person.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() userId?: string | null;
  @ApiPropertyOptional({ nullable: true, enum: POSITION_KEYS, description: 'POSITION steps: resolved from Setting approver.financeHead, approver.cto or approver.ceo.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsIn(POSITION_KEYS)
  positionKey?: (typeof POSITION_KEYS)[number] | null;
}

class RuleConditions {
  @ApiPropertyOptional({ nullable: true, description: 'REQUEST rules only.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() requestTypeId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'A category matches itself and its sub-categories.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() categoryId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() departmentId?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '100000', description: 'Amount from, inclusive. PKR, decimal string.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Transform(asString)
  @IsString()
  @Matches(MONEY)
  minAmount?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '500000', description: 'Amount to, exclusive. PKR, decimal string.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Transform(asString)
  @IsString()
  @Matches(MONEY)
  maxAmount?: string | null;
}

export class CreateApprovalRuleBody extends RuleConditions {
  @ApiProperty({ maxLength: 120 }) @IsString() @Length(1, 120) name!: string;
  @ApiProperty({ enum: APPROVAL_SUBJECTS }) @IsIn(APPROVAL_SUBJECTS) subject!: (typeof APPROVAL_SUBJECTS)[number];
  @ApiPropertyOptional({ default: false, description: 'An additive rule adds its steps after the base rule instead of competing with it.' }) @IsOptional() @IsBoolean() isAdditive?: boolean;
  @ApiPropertyOptional({ default: 100, minimum: 0, maximum: MAX_PRIORITY, description: 'Highest priority wins among base rules.' }) @IsOptional() @IsInt() @Min(0) @Max(MAX_PRIORITY) priority?: number;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() active?: boolean;
  @ApiProperty({ type: [RuleStepBody], minItems: 1, maxItems: MAX_RULE_STEPS, description: 'In order: the first is decided first.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RULE_STEPS)
  @ValidateNested({ each: true })
  @Type(() => RuleStepBody)
  steps!: RuleStepBody[];
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000, description: 'Why the rule changes. Stored on the pending change and the audit rows. Default: a sentence naming the rule.' })
  @IsOptional()
  @IsString()
  @Length(10, 1000)
  reason?: string;
}

export class UpdateApprovalRuleBody extends RuleConditions {
  @ApiPropertyOptional({ maxLength: 120 }) @IsOptional() @IsString() @Length(1, 120) name?: string;
  @ApiPropertyOptional({ enum: APPROVAL_SUBJECTS }) @IsOptional() @IsIn(APPROVAL_SUBJECTS) subject?: (typeof APPROVAL_SUBJECTS)[number];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isAdditive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(MAX_PRIORITY) priority?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
  @ApiPropertyOptional({ type: [RuleStepBody], description: 'Replaces every step.' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RULE_STEPS)
  @ValidateNested({ each: true })
  @Type(() => RuleStepBody)
  steps?: RuleStepBody[];
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000 }) @IsOptional() @IsString() @Length(10, 1000) reason?: string;
}

export class ArchiveApprovalRuleBody {
  @ApiPropertyOptional({ minLength: 10, maxLength: 1000 }) @IsOptional() @IsString() @Length(10, 1000) reason?: string;
}

export class ListApprovalRulesQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ enum: APPROVAL_SUBJECTS }) @IsOptional() @IsIn(APPROVAL_SUBJECTS) subject?: (typeof APPROVAL_SUBJECTS)[number];
  @ApiPropertyOptional({ description: 'true: active rules only, false: inactive only.' }) @IsOptional() @IsIn(['true', 'false']) active?: string;
  @ApiPropertyOptional({ description: 'true: include archived rules.' }) @IsOptional() @IsIn(['true', 'false']) archived?: string;
  @ApiPropertyOptional({ description: 'Part of the name.' }) @IsOptional() @IsString() q?: string;
}

/** The draft of a rule in a simulation: like a rule body, without the reason. */
export class SimulateDraftBody extends RuleConditions {
  @ApiProperty() @IsString() @Length(1, 120) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isAdditive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(MAX_PRIORITY) priority?: number;
  @ApiProperty({ type: [RuleStepBody] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RULE_STEPS)
  @ValidateNested({ each: true })
  @Type(() => RuleStepBody)
  steps!: RuleStepBody[];
}

export class SimulateApprovalRuleBody {
  @ApiProperty({ enum: APPROVAL_SUBJECTS }) @IsIn(APPROVAL_SUBJECTS) subject!: (typeof APPROVAL_SUBJECTS)[number];
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsUUID() requestTypeId?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional({ nullable: true, description: "Default: the requester's department." }) @IsOptional() @IsUUID() departmentId?: string;
  @ApiProperty({ example: '250000', description: 'Sample amount in PKR.' }) @Transform(asString) @IsString() @Matches(MONEY) amount!: string;
  @ApiPropertyOptional({ description: 'Whose chain to resolve (line manager, department). Default: the caller.' }) @IsOptional() @IsUUID() requesterId?: string;
  @ApiPropertyOptional({ description: 'An unsaved rule to try next to the live rules. With draftRuleId it replaces that rule.', type: () => SimulateDraftBody })
  @IsOptional()
  @ValidateNested()
  @Type(() => SimulateDraftBody)
  draft?: SimulateDraftBody;
  @ApiPropertyOptional({ description: 'The live rule the draft replaces.' }) @IsOptional() @IsUUID() draftRuleId?: string;
}
