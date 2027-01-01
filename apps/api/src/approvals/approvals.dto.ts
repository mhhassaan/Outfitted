import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

export class ApproveBody {
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class RejectBody {
  @ApiProperty({ minLength: 10, maxLength: 1000, description: 'Why the step is rejected; at least Setting approval.rejectMinChars characters. The requester sees it.' })
  @IsNotEmpty({ message: 'A reason is required' })
  @IsString({ message: 'A reason must be text' })
  @MaxLength(1000, { message: 'A reason must be 1,000 characters or less' })
  comment!: string;
}

export class OverrideBody {
  @ApiProperty({ minLength: 10, maxLength: 1000, description: 'Why the Super Admin approves ahead (Setting audit.reasonMinLength). Stored on the override row and the audit row.' })
  @IsNotEmpty({ message: 'A reason is required' })
  @IsString({ message: 'A reason must be text' })
  @MaxLength(1000, { message: 'A reason must be 1,000 characters or less' })
  reason!: string;
}

export class DelegateBody {
  @ApiProperty() @IsUUID() delegateId!: string;
  @ApiPropertyOptional({ example: '2026-12-22T12:00:00Z', description: 'End of the delegation. Default: the end of the next working day.' }) @IsOptional() @IsISO8601() endsAt?: string;
}

export class CreateDelegationBody {
  @ApiPropertyOptional({ description: 'The approver who delegates. Default: the caller. Another approver needs delegations.manage.' }) @IsOptional() @IsUUID() delegatorId?: string;
  @ApiProperty() @IsUUID() delegateId!: string;
  @ApiProperty({ example: '2026-12-21T00:00:00+05:00', description: 'On or after today (company calendar).' }) @IsISO8601() startsAt!: string;
  @ApiProperty({ example: '2026-12-24T23:59:59+05:00', description: 'After startsAt; at most Setting delegation.maxDays later.' }) @IsISO8601() endsAt!: string;
  @ApiPropertyOptional({ maxLength: 200 }) @IsOptional() @IsString() @Length(1, 200) reason?: string;
}
