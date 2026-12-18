import { Controller, Get } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Authenticated, Principal } from '../common/permissions';
import { WaitingService } from './waiting.service';

@ApiTags('me')
@ApiCookieAuth()
@Controller('me')
export class MeController {
  constructor(private readonly waiting: WaitingService) {}

  @Get('waiting')
  @Authenticated()
  @ApiOperation({
    summary: 'What needs my action, live (FR-NTF-021, UI-022)',
    description:
      'Approval steps (own, delegated, escalated), handover acknowledgements, clearance sign-offs, requests to fulfil, reservation offers, seat reclaim notices, vendor returns and contracts ending, each with age in working days, a link and an `overdue` flag once older than Setting approval.escalationDays. Only the caller\'s own work is listed.',
  })
  @ApiOkResponse({ description: 'One array per source, `counts`, `total`, `overdueCount` and `escalationDays`' })
  @ApiErrorResponses(401)
  get(@CurrentPrincipal() principal: Principal) {
    return this.waiting.forCaller(principal);
  }
}
