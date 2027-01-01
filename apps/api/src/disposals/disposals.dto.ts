import { DataWipeMethod, DisposalMethod } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class ProposeDisposalBody {
  @ApiProperty({ format: 'uuid' }) @IsUUID() assetId!: string;
  @ApiProperty({ enum: DisposalMethod }) @IsEnum(DisposalMethod) method!: DisposalMethod;
  @ApiProperty({ type: String, maxLength: 1000 }) @IsString() @MaxLength(1000) reason!: string;
}

export class ReportLossBody {
  @ApiProperty({ type: String, maxLength: 1000 }) @IsString() @MaxLength(1000) reason!: string;
  @ApiPropertyOptional({ type: Boolean }) @IsOptional() @IsBoolean() theft?: boolean;
  @ApiPropertyOptional({ type: String, maxLength: 60 }) @IsOptional() @IsString() @MaxLength(60) policeReportRef?: string;
  @ApiPropertyOptional({ type: String, maxLength: 60 }) @IsOptional() @IsString() @MaxLength(60) policeRef?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() lossAttachmentId?: string;
  @ApiPropertyOptional({ format: 'date-time' }) @IsOptional() @IsISO8601() lastSeenAt?: string;
}

export class DisposalWipeBody {
  @ApiProperty({ enum: DataWipeMethod }) @IsEnum(DataWipeMethod) dataWipeMethod!: DataWipeMethod;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() wipeDoneById?: string;
  @ApiPropertyOptional({ format: 'date-time' }) @IsOptional() @IsISO8601() wipeDoneAt?: string;
  @ApiPropertyOptional({ type: String, maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class DisposalDecisionBody {
  @ApiProperty({ enum: ['APPROVE', 'REJECT', 'APPROVED', 'REJECTED'] }) @IsIn(['APPROVE', 'REJECT', 'APPROVED', 'REJECTED']) decision!: 'APPROVE' | 'REJECT' | 'APPROVED' | 'REJECTED';
  @ApiPropertyOptional({ type: String, maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class CompleteDisposalBody {
  @ApiProperty({ type: String, maxLength: 1000 }) @IsString() @MaxLength(1000) reason!: string;
  @IsString() @Matches(/^\d{1,12}(\.\d{1,2})?$/) proceeds!: string;
  @ApiPropertyOptional({ enum: ['PKR'] }) @IsOptional() @IsIn(['PKR']) currency?: string;
  @ApiPropertyOptional({ type: String, maxLength: 150 }) @IsOptional() @IsString() @MaxLength(150) counterparty?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() certificateAttachmentId?: string;
}
