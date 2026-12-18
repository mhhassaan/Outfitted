import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AttachmentKind } from '@prisma/client';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { ATTACHMENT_OWNER_TYPES } from './attachment-owner.registry';

export const ATTACHMENT_KINDS = Object.values(AttachmentKind);
/** Kinds that carry price information: opened only with assets.cost.read, reports.finance or a purchase read code. */
export const GATED_KINDS: readonly string[] = ['INVOICE', 'QUOTE'];

export class UploadAttachmentBody {
  @ApiProperty({ enum: ATTACHMENT_OWNER_TYPES }) @IsIn(ATTACHMENT_OWNER_TYPES as unknown as string[]) ownerType!: string;
  @ApiProperty() @IsUUID() ownerId!: string;
  @ApiPropertyOptional({ enum: ATTACHMENT_KINDS, default: 'OTHER' }) @IsOptional() @IsIn(ATTACHMENT_KINDS) kind?: AttachmentKind;
}

export class ListAttachmentsQuery {
  @ApiProperty({ enum: ATTACHMENT_OWNER_TYPES, description: 'filter[ownerType]' }) @IsOptional() @IsString() ownerType?: string;
  @ApiProperty({ description: 'filter[ownerId]' }) @IsOptional() @IsString() ownerId?: string;
  @ApiPropertyOptional() @IsOptional() filter?: Record<string, unknown>;
}

export class AttachmentResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'Original file name (data only; also sent in the download header).' }) name!: string;
  @ApiProperty() size!: number;
  @ApiProperty() contentType!: string;
  @ApiProperty() ownerType!: string;
  @ApiProperty() ownerId!: string;
  @ApiProperty({ enum: ATTACHMENT_KINDS }) kind!: string;
  @ApiProperty() uploadedById!: string;
  @ApiProperty() createdAt!: string;
}
