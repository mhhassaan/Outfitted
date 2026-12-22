import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { flatQuery } from '../assets/flat-query';
import { ApiErrorResponses } from '../common/api-docs';
import { ApiError } from '../common/api-error';
import { Principal, RequirePermission } from '../common/permissions';
import { LoanReservationsService } from './loan-reservations.service';
import { LoanPerm } from './loans-permissions';
import {
  AcknowledgeLoanBody,
  CancelReservationBody,
  CheckoutBody,
  CreateReservationBody,
  ExtendBody,
  FulfilReservationBody,
  MarkLostBody,
  RecordLoanWipeBody,
  ResolveLostBody,
  ReturnLoanBody,
} from './loans.dto';
import { LoansService } from './loans.service';

const filters =
  (...names: string[]) =>
  (target: object, key: string | symbol, d: PropertyDescriptor) =>
    [
      ApiQuery({ name: 'page', required: false }),
      ApiQuery({ name: 'pageSize', required: false }),
      ApiQuery({ name: 'sort', required: false }),
      ...names.map((n) => ApiQuery({ name: `filter[${n}]`, required: false })),
    ].forEach((f) => f(target, key, d));

@ApiTags('loans')
@ApiCookieAuth()
@Controller('loans')
export class LoansController {
  constructor(private readonly loans: LoansService) {}

  @Get()
  @RequirePermission(LoanPerm.MANAGE, LoanPerm.READ)
  @filters('status', 'borrowerId', 'itemModelId', 'assetId', 'overdue', 'lossReviewPending')
  @ApiOperation({ summary: "Loans: all of them for loans.manage, the signed-in borrower's own (or team) with assets.read" })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    return this.loans.list(flatQuery(raw), p);
  }

  @Get('pool')
  @RequirePermission(LoanPerm.MANAGE, LoanPerm.READ)
  @ApiOperation({ summary: 'The pool at a glance: per item model free, held, on loan, in repair and waiting, with the free assets' })
  @ApiErrorResponses(401, 403)
  pool() {
    return this.loans.pool();
  }

  @Get(':id')
  @RequirePermission(LoanPerm.MANAGE, LoanPerm.READ)
  @ApiOperation({ summary: 'One loan' })
  @ApiErrorResponses(401, 403, 404)
  one(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.loans.get(id, p);
  }

  @Post('checkout')
  @RequirePermission(LoanPerm.MANAGE)
  @Audited(AuditAction.LOAN_CHECKOUT)
  @ApiOperation({ summary: 'Check a pool asset out to a borrower (asset ON_LOAN, due date from the loan period). Collects the hold when the borrower has one.' })
  @ApiCreatedResponse({ description: 'The loan' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  checkout(@Body() body: CheckoutBody, @CurrentPrincipal() p: Principal) {
    return this.loans.checkout(body, p);
  }

  @Post(':id/extend')
  @HttpCode(200)
  @RequirePermission(LoanPerm.MANAGE, LoanPerm.READ)
  @Audited(AuditAction.LOAN_EXTEND)
  @ApiOperation({ summary: 'Extend the loan once (loan.maxExtensions), only when it is not overdue and nobody waits for the item model. IT or the borrower.' })
  @ApiOkResponse({ description: 'The loan, status EXTENDED' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  extend(@Param('id', ParseUUIDPipe) id: string, @Body() body: ExtendBody, @CurrentPrincipal() p: Principal) {
    return this.loans.extend(id, body, p);
  }

  @Post(':id/acknowledge')
  @HttpCode(200)
  @RequirePermission(LoanPerm.MANAGE, LoanPerm.READ)
  @Audited(AuditAction.ASSET_UPDATE)
  @ApiOperation({ summary: 'The borrower confirms receipt and the condition seen (BR-044). Repeating it returns the same loan.' })
  @ApiOkResponse({ description: 'The loan with acknowledgedAt set' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  acknowledge(@Param('id', ParseUUIDPipe) id: string, @Body() body: AcknowledgeLoanBody, @CurrentPrincipal() p: Principal) {
    return this.loans.acknowledge(id, body, p);
  }

  @Post(':id/return')
  @HttpCode(200)
  @RequirePermission(LoanPerm.MANAGE)
  @Audited(AuditAction.LOAN_RETURN)
  @ApiOperation({ summary: 'Check in with condition and, for a wipe category, the data wipe record. Offers the asset to the reservation queue.' })
  @ApiOkResponse({ description: 'The loan, status RETURNED' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  return(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReturnLoanBody, @CurrentPrincipal() p: Principal) {
    return this.loans.returnLoan(id, body, p);
  }

  @Post(':id/wipe')
  @HttpCode(200)
  @RequirePermission(LoanPerm.MANAGE)
  @Audited(AuditAction.LOAN_WIPE)
  @ApiOperation({ summary: 'Record the data wipe of a returned device afterwards; lifts the next-loan block' })
  @ApiOkResponse({ description: 'The loan' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  wipe(@Param('id', ParseUUIDPipe) id: string, @Body() body: RecordLoanWipeBody, @CurrentPrincipal() p: Principal) {
    return this.loans.recordWipe(id, body, p);
  }

  @Post(':id/mark-lost')
  @HttpCode(200)
  @RequirePermission(LoanPerm.MANAGE)
  @Audited(AuditAction.LOAN_MARK_LOST)
  @ApiOperation({ summary: 'Report the loan lost: LOST pending review, the asset stays ON_LOAN until a reviewer confirms (BR-040)' })
  @ApiOkResponse({ description: 'The loan, status LOST' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  markLost(@Param('id', ParseUUIDPipe) id: string, @Body() body: MarkLostBody, @CurrentPrincipal() p: Principal) {
    return this.loans.markLost(id, body.reason, p);
  }

  @Post(':id/resolve-lost')
  @HttpCode(200)
  @RequirePermission(LoanPerm.MANAGE)
  @Audited(AuditAction.LOAN_RESOLVE_LOST)
  @ApiOperation({ summary: 'Resolve a loss review: FOUND (asset back in stock, loan RETURNED) or WRITE_OFF (loss confirmed, asset LOST)' })
  @ApiOkResponse({ description: 'The loan' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  resolveLost(@Param('id', ParseUUIDPipe) id: string, @Body() body: ResolveLostBody, @CurrentPrincipal() p: Principal) {
    return this.loans.resolveLost(id, body, p);
  }
}

@ApiTags('loans')
@ApiCookieAuth()
@Controller('loan-reservations')
export class LoanReservationsController {
  constructor(
    private readonly reservations: LoanReservationsService,
    private readonly loans: LoansService,
  ) {}

  // Fixed paths first: `calendar` must not be read as an id.
  @Get('calendar')
  @RequirePermission(LoanPerm.MANAGE, LoanPerm.READ)
  @ApiOperation({ summary: 'Per item model calendar: free pool items per day, loans, holds and the queue' })
  @ApiQuery({ name: 'itemModelId', required: true })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiErrorResponses(400, 401, 403, 404)
  calendar(@Query() q: { itemModelId?: string; from?: string; to?: string }) {
    return this.reservations.calendarFor(requireUuid(q.itemModelId), q.from, q.to);
  }

  @Get()
  @RequirePermission(LoanPerm.MANAGE, LoanPerm.REQUEST)
  @filters('itemModelId', 'status', 'userId')
  @ApiOperation({ summary: 'Reservations: the whole queue for loans.manage, your own otherwise' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    return this.reservations.list(flatQuery(raw), p);
  }

  @Post()
  @RequirePermission(LoanPerm.REQUEST)
  @Audited(AuditAction.LOAN_RESERVATION_CREATE)
  @ApiOperation({ summary: 'Join the queue for an item model when no pool asset is free (first come first served)' })
  @ApiCreatedResponse({ description: 'The reservation with its queue position' })
  @ApiErrorResponses(400, 401, 403, 409, 422)
  create(@Body() body: CreateReservationBody, @CurrentPrincipal() p: Principal) {
    return this.reservations.create(body, p);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission(LoanPerm.MANAGE, LoanPerm.REQUEST)
  @Audited(AuditAction.LOAN_RESERVATION_CANCEL)
  @ApiOperation({ summary: 'Cancel a reservation (owner or loans.manage). A cancelled hold goes to the next person in the queue.' })
  @ApiErrorResponses(401, 403, 404, 409)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Query() q: CancelReservationBody, @CurrentPrincipal() p: Principal): Promise<void> {
    await this.reservations.cancel(id, q, p);
  }

  @Post(':id/fulfil')
  @HttpCode(200)
  @RequirePermission(LoanPerm.MANAGE)
  @Audited(AuditAction.LOAN_RESERVATION_FULFIL)
  @ApiOperation({ summary: 'Hand over the asset: collects the held loan (RESERVED to ACTIVE) and marks the reservation FULFILLED' })
  @ApiOkResponse({ description: 'The loan' })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  fulfil(@Param('id', ParseUUIDPipe) id: string, @Body() body: FulfilReservationBody, @CurrentPrincipal() p: Principal) {
    return this.loans.fulfilReservation(id, body, p);
  }
}

function requireUuid(v: string | undefined): string {
  if (!v || !/^[0-9a-f-]{36}$/i.test(v)) throw ApiError.validation([{ field: 'itemModelId', message: 'a valid item model id is required' }]);
  return v;
}
