import { Controller, Get, Header } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Authenticated, Principal } from '../common/permissions';
import { DashboardService } from './dashboard.service';

@ApiTags('dashboard')
@ApiCookieAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @Authenticated()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Get personal and permission-scoped dashboard widgets' })
  @ApiOkResponse({ description: 'A timestamp and the dashboard panels visible to the caller' })
  @ApiErrorResponses(401)
  get(@CurrentPrincipal() principal: Principal) {
    return this.dashboard.forCaller(principal);
  }

  @Get('trends')
  @Authenticated()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Get weekly trend series for the last 8 weeks, limited to what the caller may see' })
  @ApiOkResponse({ description: 'A timestamp and the trend series visible to the caller' })
  @ApiErrorResponses(401)
  trends(@CurrentPrincipal() principal: Principal) {
    return this.dashboard.trends(principal);
  }
}
