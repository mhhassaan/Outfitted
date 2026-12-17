import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, Principal } from '../../common/permissions';
import { parseFilters } from '../../common/pagination';
import { ApiListQuery, ListParams, ReasonBody } from '../master.util';
import { AttachmentResponse, ListAttachmentsQuery, UploadAttachmentBody } from './attachments.dto';
import { AttachmentsService, MAX_ATTACHMENT_BYTES } from './attachments.service';

@ApiTags('attachments')
@ApiCookieAuth()
@Controller('attachments')
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Post()
  @Authenticated()
  @Audited(AuditAction.ATTACHMENT_UPLOAD)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'ownerType', 'ownerId'],
      properties: { file: { type: 'string', format: 'binary' }, ownerType: { type: 'string' }, ownerId: { type: 'string' }, kind: { type: 'string' } },
    },
  })
  @ApiOperation({ summary: 'Upload a PDF, PNG, JPEG or WEBP (10 MB, 20 per record, sniffed by content). attachments.manage, or write permission on (or creator of) the parent.' })
  @ApiCreatedResponse({ type: AttachmentResponse })
  @ApiErrorResponses(400, 401, 403, 404, 422)
  upload(@UploadedFile() file: Express.Multer.File | undefined, @Body() body: UploadAttachmentBody, @CurrentPrincipal() p: Principal) {
    return this.attachments.upload(file, body, p);
  }

  @Get()
  @Authenticated()
  @ApiListQuery('ownerType', 'ownerId')
  @ApiOperation({ summary: 'Attachments of one record: filter[ownerType] and filter[ownerId]. INVOICE and QUOTE files are listed only to holders of assets.cost.read or reports.finance.' })
  @ApiOkResponse({ type: [AttachmentResponse] })
  @ApiErrorResponses(400, 401, 404)
  list(@ListParams() q: ListAttachmentsQuery, @CurrentPrincipal() p: Principal) {
    const f = parseFilters(q as Record<string, unknown>, ['ownerType', 'ownerId']);
    return this.attachments.list(f.ownerType?.[0], f.ownerId?.[0], p);
  }

  @Get(':id/download')
  @Authenticated()
  @ApiOperation({ summary: 'Download (Content-Disposition: attachment). Parent read check; INVOICE and QUOTE also need assets.cost.read or reports.finance; an INVOICE download is audited.' })
  @ApiErrorResponses(401, 403, 404)
  download(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal, @Res() res: Response) {
    return this.attachments.download(id, p, res);
  }

  @Delete(':id')
  @HttpCode(204)
  @Authenticated()
  @Audited(AuditAction.ATTACHMENT_REMOVE)
  @ApiOperation({ summary: 'Remove an attachment (reason required; the file is retired, the audit row stays)' })
  @ApiNoContentResponse()
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonBody, @CurrentPrincipal() p: Principal) {
    await this.attachments.remove(id, body.reason, p);
  }
}
