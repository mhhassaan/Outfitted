import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Authenticated, Principal, RequirePermission } from '../common/permissions';
import { parseIfMatch } from '../assets/assets.controller';
import { CreateRequestTypeBody, RequestTypeResponse, UpdateRequestTypeBody } from './request-types.dto';
import { RequestTypesService } from './request-types.service';
import { RequestFulfilment } from './request-fulfilment.service';
import { CancelLineBody, CancelRequestBody, CommentBody, CreateRequestBody, FulfilBody, LineCostBody, ReserveLineBody, UpdateRequestBody } from './requests.dto';
import { REPORTS_FINANCE, REQ_CREATE, REQ_FULFIL, REQ_ONBEHALF, REQ_READ, RequestsService } from './requests.service';

@ApiTags('requests')
@ApiCookieAuth()
@Controller('request-types')
export class RequestTypesController {
  constructor(
    private readonly requests: RequestsService,
    private readonly types: RequestTypesService,
  ) {}

  @Get()
  @Authenticated()
  @ApiOperation({ summary: 'Request types a request can be raised from. Filters: kind, active (default true).' })
  @ApiOkResponse({ description: 'Page of request types' })
  @ApiErrorResponses(400, 401)
  @ApiQuery({ name: 'kind', required: false })
  @ApiQuery({ name: 'active', required: false })
  list(@Query() raw: Record<string, unknown>) {
    return this.requests.listTypes(raw);
  }

  @Post()
  @RequirePermission('settings.manage')
  @Audited(AuditAction.MASTER_CREATE)
  @ApiOperation({ summary: 'Create a request type with its extra form fields' })
  @ApiCreatedResponse({ type: RequestTypeResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateRequestTypeBody) {
    return this.types.create(body);
  }

  @Patch(':id')
  @RequirePermission('settings.manage')
  @Audited(AuditAction.MASTER_UPDATE)
  @ApiOperation({ summary: 'Change a request type; active=false archives it, active=true restores it' })
  @ApiOkResponse({ type: RequestTypeResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateRequestTypeBody) {
    return this.types.update(id, body);
  }
}

@ApiTags('requests')
@ApiCookieAuth()
@Controller('requests')
export class RequestsController {
  constructor(
    private readonly requests: RequestsService,
    private readonly fulfilment: RequestFulfilment,
  ) {}

  @Get()
  @RequirePermission(REQ_READ)
  @ApiOperation({ summary: 'List requests inside the caller scope (OWN, TEAM, ALL) plus the requests they approve (FR-REQ-046)' })
  @ApiOkResponse({ description: 'Page of requests' })
  @ApiErrorResponses(400, 401, 403)
  @ApiQuery({ name: 'filter[status]', required: false })
  @ApiQuery({ name: 'filter[kind]', required: false })
  @ApiQuery({ name: 'filter[urgent]', required: false })
  @ApiQuery({ name: 'filter[requesterId]', required: false })
  @ApiQuery({ name: 'filter[createdFrom]', required: false })
  @ApiQuery({ name: 'filter[createdTo]', required: false })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'sort', required: false })
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.requests.list(raw, principal);
  }

  @Post()
  @RequirePermission(REQ_CREATE, REQ_ONBEHALF)
  @Audited(AuditAction.REQUEST_CREATE)
  @ApiOperation({ summary: 'Create a request: DRAFT, or submitted at once with `submit` true (chain saved). Line costs are set by the server.' })
  @ApiCreatedResponse({ description: 'Request' })
  @ApiErrorResponses(400, 401, 403, 409, 422)
  create(@Body() body: CreateRequestBody, @CurrentPrincipal() principal: Principal) {
    return this.requests.create(body, principal);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One request with lines, approval chain, comments, timeline and links. 404 outside the caller scope unless they approve it.' })
  @ApiOkResponse({ description: 'Request' })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.requests.get(id, principal);
  }

  @Patch(':id')
  @RequirePermission(REQ_CREATE)
  @Audited(AuditAction.REQUEST_UPDATE)
  @ApiOperation({ summary: 'Change a DRAFT request (409 INVALID_TRANSITION otherwise). Accepts If-Match with the version.' })
  @ApiOkResponse({ description: 'Request' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateRequestBody, @Headers('if-match') ifMatch: string | undefined, @CurrentPrincipal() principal: Principal) {
    return this.requests.update(id, body, principal, parseIfMatch(ifMatch));
  }

  @Post(':id/submit')
  @HttpCode(200)
  @RequirePermission(REQ_CREATE)
  @Audited(AuditAction.REQUEST_SUBMIT)
  @ApiOperation({ summary: 'Submit a DRAFT: the approval chain is built and saved, the request is PENDING_APPROVAL (or APPROVED when its type needs no approval)' })
  @ApiOkResponse({ description: 'Request with the saved chain' })
  @ApiErrorResponses(401, 403, 404, 409)
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.requests.submit(id, principal);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(REQ_CREATE, REQ_FULFIL)
  @Audited(AuditAction.REQUEST_CANCEL)
  @ApiOperation({ summary: 'Cancel: the requester until fulfilment starts; a requests.fulfil holder from IN_FULFILMENT, with a reason of 10 to 1,000 characters' })
  @ApiOkResponse({ description: 'Request CANCELLED; toReturn lists handed-out items still to be returned' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: CancelRequestBody, @CurrentPrincipal() principal: Principal) {
    return this.requests.cancel(id, body, principal);
  }

  @Patch(':id/lines/:lineId/cost')
  @RequirePermission(REQ_FULFIL, REPORTS_FINANCE)
  @Audited(AuditAction.REQUEST_ESTIMATE_UPDATE)
  @ApiOperation({ summary: 'Change a server-set line cost, with a reason (requests.fulfil or reports.finance)' })
  @ApiOkResponse({ description: 'RequestLine with the new cost and the request value' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cost(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Body() body: LineCostBody, @CurrentPrincipal() principal: Principal) {
    return this.requests.updateLineCost(id, lineId, body, principal);
  }

  @Post(':id/fulfil')
  @HttpCode(200)
  @RequirePermission(REQ_FULFIL)
  @Audited(AuditAction.REQUEST_FULFIL)
  @ApiOperation({ summary: 'Fulfil lines: assign assets, give license seats, issue consumables. APPROVED moves to IN_FULFILMENT, the last line completes the request.' })
  @ApiOkResponse({ description: 'Request IN_FULFILMENT or COMPLETED' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  fulfil(@Param('id', ParseUUIDPipe) id: string, @Body() body: FulfilBody, @CurrentPrincipal() principal: Principal) {
    return this.fulfilment.fulfil(id, body, principal);
  }

  @Post(':id/lines/:lineId/reserve')
  @HttpCode(200)
  @RequirePermission(REQ_FULFIL)
  @Audited(AuditAction.REQUEST_RESERVE)
  @ApiOperation({ summary: 'Hold an IN_STOCK asset for a line. The first hold moves APPROVED to IN_FULFILMENT. No one else can be given the asset while it is held.' })
  @ApiOkResponse({ description: 'Request IN_FULFILMENT' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  reserve(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Body() body: ReserveLineBody, @CurrentPrincipal() principal: Principal) {
    return this.fulfilment.reserve(id, lineId, body.assetId, principal);
  }

  @Delete(':id/lines/:lineId/reserve')
  @RequirePermission(REQ_FULFIL)
  @Audited(AuditAction.REQUEST_RESERVE_RELEASE)
  @ApiOperation({ summary: 'Release the asset a line holds' })
  @ApiOkResponse({ description: 'Request detail' })
  @ApiErrorResponses(401, 403, 404, 409)
  release(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @CurrentPrincipal() principal: Principal) {
    return this.fulfilment.release(id, lineId, principal);
  }

  @Post(':id/lines/:lineId/cancel')
  @HttpCode(200)
  @RequirePermission(REQ_FULFIL)
  @Audited(AuditAction.REQUEST_LINE_CANCEL)
  @ApiOperation({
    summary: 'Cancel one line of an approved request, with a note of 10 to 1,000 characters. A held asset is released. The request completes when every line is fulfilled or cancelled.',
  })
  @ApiOkResponse({ description: 'Request IN_FULFILMENT or COMPLETED' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cancelLine(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Body() body: CancelLineBody, @CurrentPrincipal() principal: Principal) {
    return this.fulfilment.cancelLine(id, lineId, body.note, principal);
  }

  @Get(':id/comments')
  @Authenticated()
  @ApiOperation({ summary: 'Comments of a request, oldest first' })
  @ApiOkResponse({ description: 'Comment[]' })
  @ApiErrorResponses(401, 404)
  comments(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.requests.comments(id, principal);
  }

  @Post(':id/comments')
  @Authenticated()
  @Audited(AuditAction.REQUEST_COMMENT)
  @ApiOperation({ summary: 'Add a comment; the requester and the other participants are notified' })
  @ApiCreatedResponse({ description: 'Comment' })
  @ApiErrorResponses(400, 401, 404)
  addComment(@Param('id', ParseUUIDPipe) id: string, @Body() body: CommentBody, @CurrentPrincipal() principal: Principal) {
    return this.requests.addComment(id, body.body, principal);
  }
}
