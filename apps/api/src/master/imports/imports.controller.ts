import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Authenticated, Principal } from '../../common/permissions';
import { ApiListQuery, ListParams } from '../master.util';
import { ImportBatchPage, ImportBatchView, ImportBody, ListImportsQuery } from './imports.dto';
import { ImportsService, MAX_IMPORT_BYTES } from './imports.service';

function sendCsv(res: Response, fileName: string, body: string | Buffer): void {
  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.send(typeof body === 'string' ? Buffer.from(body, 'utf8') : body);
}

@ApiTags('imports')
@ApiCookieAuth()
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get()
  @Authenticated()
  @ApiListQuery('entity', 'dryRun', 'byUserId')
  @ApiOperation({ summary: 'Import batches of the entities the caller may import; filter[entity], [dryRun], [byUserId]' })
  @ApiOkResponse({ type: ImportBatchPage })
  @ApiErrorResponses(400, 401, 403)
  list(@ListParams() q: ListImportsQuery, @CurrentPrincipal() p: Principal) {
    return this.imports.list(q, p);
  }

  @Get(':entity/template')
  @Authenticated()
  @ApiOperation({ summary: 'CSV template: the header row and one example row' })
  @ApiErrorResponses(401, 403, 404)
  template(@Param('entity') entity: string, @CurrentPrincipal() p: Principal, @Res() res: Response) {
    const t = this.imports.template(entity, p);
    sendCsv(res, t.fileName, t.body);
  }

  @Post(':entity')
  @HttpCode(200)
  @Authenticated()
  @Audited(AuditAction.IMPORT_RUN)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' }, dryRun: { type: 'string', enum: ['true', 'false'], default: 'true' } } } })
  @ApiOperation({
    summary: 'Dry run (default, 200, writes nothing) or real run (dryRun=false, 201): the real run needs a passing dry run of the same file (SHA-256) within 60 minutes and is all or nothing',
  })
  @ApiOkResponse({ type: ImportBatchView })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  async run(
    @Param('entity') entity: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: ImportBody,
    @CurrentPrincipal() p: Principal,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dryRun = body.dryRun !== 'false';
    const out = await this.imports.run(entity, file, dryRun, p);
    res.status(dryRun ? 200 : 201);
    return out;
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One batch with counts and the first 200 errors' })
  @ApiOkResponse({ type: ImportBatchView })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.imports.get(id, p);
  }

  @Get(':id/errors.csv')
  @Authenticated()
  @ApiOperation({ summary: 'Error report with every error row (CSV, formula safe)' })
  @ApiErrorResponses(401, 403, 404)
  async errors(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal, @Res() res: Response) {
    const r = await this.imports.errorsCsv(id, p);
    sendCsv(res, r.fileName, r.body);
  }

  @Get(':id/credentials.csv')
  @Authenticated()
  @ApiOperation({ summary: 'Temporary passwords of a users import: the importer only, one download (410 afterwards)' })
  @ApiErrorResponses(401, 403, 404)
  async credentials(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal, @Res() res: Response) {
    const r = await this.imports.credentialsCsv(id, p);
    sendCsv(res, r.fileName, r.body);
  }
}
