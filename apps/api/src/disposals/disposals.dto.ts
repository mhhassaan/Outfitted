import { DataWipeMethod, DisposalMethod } from '@prisma/client';
import { IsBoolean, IsEnum, IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class ProposeDisposalBody {
  @IsUUID() assetId!: string;
  @IsEnum(DisposalMethod) method!: DisposalMethod;
  @IsString() @MaxLength(1000) reason!: string;
}

export class ReportLossBody {
  @IsString() @MaxLength(1000) reason!: string;
  @IsOptional() @IsBoolean() theft?: boolean;
  @IsOptional() @IsString() @MaxLength(60) policeReportRef?: string;
  @IsOptional() @IsString() @MaxLength(60) policeRef?: string;
  @IsOptional() @IsUUID() lossAttachmentId?: string;
  @IsOptional() @IsISO8601() lastSeenAt?: string;
}

export class DisposalWipeBody {
  @IsEnum(DataWipeMethod) dataWipeMethod!: DataWipeMethod;
  @IsOptional() @IsUUID() wipeDoneById?: string;
  @IsOptional() @IsISO8601() wipeDoneAt?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class DisposalDecisionBody {
  @IsIn(['APPROVE', 'REJECT', 'APPROVED', 'REJECTED']) decision!: 'APPROVE' | 'REJECT' | 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class CompleteDisposalBody {
  @IsString() @MaxLength(1000) reason!: string;
  @IsString() @Matches(/^\d{1,12}(\.\d{1,2})?$/) proceeds!: string;
  @IsOptional() @IsIn(['PKR']) currency?: string;
  @IsOptional() @IsString() @MaxLength(150) counterparty?: string;
  @IsOptional() @IsUUID() certificateAttachmentId?: string;
}
