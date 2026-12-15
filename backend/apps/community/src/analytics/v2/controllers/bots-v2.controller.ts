import { ApiKeyAccess } from '../../../api-key/api-key-access.decorator'
import {
  Controller,
  Get,
  Headers,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger'

import { Auth } from '../../../auth/decorators'
import { CurrentUserId } from '../../../auth/decorators/current-user-id.decorator'
import { OptionalJwtAccessTokenGuard } from '../../../auth/guards'
import { AuthenticationGuard } from '../../../auth/guards/authentication.guard'
import { AppLoggerService } from '../../../logger/logger.service'
import { AnalyticsReadGuard } from '../../protection/analytics-read.guard'
import { CacheableAnalytics } from '../../protection/cacheable-analytics.decorator'
import { PublicProjectCacheInterceptor } from '../../protection/public-project-cache.interceptor'
import { AnalyticsV2Service } from '../analytics-v2.service'
import { V2BotsBreakdownDto, V2BotsQueryDto } from '../dto/bots.dto'
import { V2ProjectParamsDto } from '../dto/v2-base.dto'

@ApiTags('Analytics v2')
@ApiBearerAuth()
@ApiSecurity('apiKey')
@UseGuards(OptionalJwtAccessTokenGuard, AuthenticationGuard, AnalyticsReadGuard)
@UseInterceptors(PublicProjectCacheInterceptor)
@UsePipes(new ValidationPipe({ transform: true }))
@Controller('v2/projects/:pid/bots')
export class BotsV2Controller {
  constructor(
    private readonly analyticsV2Service: AnalyticsV2Service,
    private readonly logger: AppLoggerService,
  ) {}

  @Get('summary')
  @Auth(true, true)
  @ApiKeyAccess('analytics:read', 'params', 'pid')
  @CacheableAnalytics()
  @ApiOperation({ summary: 'Totals for tracked, ignored and AI bot requests' })
  async getSummary(
    @Param() { pid }: V2ProjectParamsDto,
    @Query() query: V2BotsQueryDto,
    @CurrentUserId() uid: string,
    @Headers() headers: { 'x-password'?: string },
  ) {
    this.logger.log(`pid: ${pid}`, 'GET /v2/projects/:pid/bots/summary')
    await this.analyticsV2Service.assertReadAccess(
      pid,
      uid,
      headers['x-password'],
    )
    return this.analyticsV2Service.getBotSummary(pid, query)
  }

  @Get('timeseries')
  @Auth(true, true)
  @ApiKeyAccess('analytics:read', 'params', 'pid')
  @CacheableAnalytics()
  @ApiOperation({
    summary: 'Tracked and ignored bot requests by time bucket and AI purpose',
  })
  async getTimeseries(
    @Param() { pid }: V2ProjectParamsDto,
    @Query() query: V2BotsQueryDto,
    @CurrentUserId() uid: string,
    @Headers() headers: { 'x-password'?: string },
  ) {
    this.logger.log(`pid: ${pid}`, 'GET /v2/projects/:pid/bots/timeseries')
    await this.analyticsV2Service.assertReadAccess(
      pid,
      uid,
      headers['x-password'],
    )
    return this.analyticsV2Service.getBotTimeseries(pid, query)
  }

  @Get('breakdown')
  @Auth(true, true)
  @ApiKeyAccess('analytics:read', 'params', 'pid')
  @CacheableAnalytics()
  @ApiOperation({
    summary: 'Top 20 values for a bot dimension and total matching requests',
  })
  async getBreakdown(
    @Param() { pid }: V2ProjectParamsDto,
    @Query() query: V2BotsBreakdownDto,
    @CurrentUserId() uid: string,
    @Headers() headers: { 'x-password'?: string },
  ) {
    this.logger.log(`pid: ${pid}`, 'GET /v2/projects/:pid/bots/breakdown')
    await this.analyticsV2Service.assertReadAccess(
      pid,
      uid,
      headers['x-password'],
    )
    return this.analyticsV2Service.getBotBreakdown(pid, query)
  }

  @Get('referrals')
  @Auth(true, true)
  @ApiKeyAccess('analytics:read', 'params', 'pid')
  @CacheableAnalytics()
  @ApiOperation({
    summary: 'Distinct sessions referred by AI assistants for the AI scope',
  })
  async getReferrals(
    @Param() { pid }: V2ProjectParamsDto,
    @Query() query: V2BotsQueryDto,
    @CurrentUserId() uid: string,
    @Headers() headers: { 'x-password'?: string },
  ) {
    this.logger.log(`pid: ${pid}`, 'GET /v2/projects/:pid/bots/referrals')
    await this.analyticsV2Service.assertReadAccess(
      pid,
      uid,
      headers['x-password'],
    )
    return this.analyticsV2Service.getBotReferrals(pid, query)
  }
}
