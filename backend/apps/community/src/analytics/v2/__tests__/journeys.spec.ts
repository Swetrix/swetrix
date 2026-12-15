import { BadRequestException } from '@nestjs/common'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { API_KEY_ACCESS } from '../../../api-key/api-key.types'
import { AnalyticsController } from '../../analytics.controller'
import { AnalyticsService } from '../../analytics.service'
import { GetJourneysDto } from '../../dto/get-journeys.dto'
import { GetJourneySessionsDto } from '../../dto/get-journey-sessions.dto'
import { AnalyticsV2Service } from '../analytics-v2.service'
import { ProjectV2Controller } from '../controllers/project-v2.controller'
import {
  V2JourneySessionsQueryDto,
  V2JourneysQueryDto,
} from '../dto/project.dto'

jest.mock('../../../common/integrations/clickhouse', () => ({}))
jest.mock('../../../common/utils', () => ({
  deriveKey: () => 'test-secret',
  getIPFromHeaders: jest.fn(),
  checkRateLimit: jest.fn(),
}))

const pid = 'testproject1'

const setup = () => {
  const analytics = Object.assign(Object.create(AnalyticsService.prototype), {
    logger: { error: jest.fn() },
    checkProjectAccess: jest.fn(),
    checkBillingAccess: jest.fn(),
    getJourneySessionsList: jest
      .fn()
      .mockResolvedValue([{ psid: 'x', cc: 'UA', br: 'Safari', sdur: 5 }]),
    getJourneys: jest
      .fn()
      .mockResolvedValue({ journeys: [], totalSessions: 0 }),
    getJourneyNodeDetails: jest
      .fn()
      .mockResolvedValue({ nodes: [], links: [] }),
    calculateTimeBucketForAllTime: jest.fn().mockResolvedValue({ diff: 5 }),
  })
  return { analytics, service: new AnalyticsV2Service(analytics, null) }
}

it('uses the same UTC range and filters for the flow, tooltips and paginated drawer', async () => {
  const { analytics, service } = setup()
  const filters = [{ dimension: 'country', operator: 'is', value: 'UA' }]
  const dto = plainToInstance(V2JourneysQueryDto, {
    from: '2026-05-03',
    to: '2026-05-03',
    timezone: 'Europe/Kyiv',
    filters: JSON.stringify(filters),
    steps: '5',
    journeys: '35',
  })
  expect(await validate(dto)).toEqual([])

  const { data, meta } = await service.getJourneys(pid, dto)
  expect(meta).toMatchObject({
    pid,
    appliedFilters: filters,
    timezone: 'Europe/Kyiv',
    from: '2026-05-02T21:00:00.000Z',
    to: '2026-05-03T20:59:59.000Z',
  })
  expect(data).toMatchObject({ journeys: [], nodeDetails: [], linkDetails: [] })
  expect(analytics.getJourneys).toHaveBeenCalledWith(
    expect.objectContaining({
      pid,
      groupFrom: '2026-05-02 21:00:00',
      groupTo: '2026-05-03 20:59:59',
      qf_0_0: 'UA',
    }),
    expect.stringContaining('cc'),
    5,
    35,
  )
  expect(analytics.getJourneyNodeDetails.mock.calls).toEqual(
    analytics.getJourneys.mock.calls,
  )
  const sessionsDto = plainToInstance(V2JourneySessionsQueryDto, {
    timezone: meta.timezone,
    from: meta.from,
    to: meta.to,
    filters: JSON.stringify(meta.appliedFilters),
    step: '2',
    page: '/next',
    limit: '30',
    offset: '60',
  })
  expect(await validate(sessionsDto)).toEqual([])
  const sessions = await service.getJourneySessions(pid, sessionsDto)
  expect(sessions.data).toEqual([
    { psid: 'x', country: 'UA', browser: 'Safari', duration: 5 },
  ])
  expect(sessions.meta).toMatchObject({
    ...meta,
    step: 2,
    page: '/next',
    limit: 30,
    offset: 60,
  })
  const [params, filtersQuery] = analytics.getJourneys.mock.calls[0]
  expect(analytics.getJourneySessionsList).toHaveBeenCalledWith(
    params,
    'Europe/Kyiv',
    2,
    '/next',
    30,
    60,
    filtersQuery,
  )
})

it('applies UTC bounds in both legacy routes, including across a DST change', async () => {
  const { analytics } = setup()
  const controller: AnalyticsController = Object.assign(
    Object.create(AnalyticsController.prototype),
    { analyticsService: analytics, logger: { log: jest.fn() } },
  )
  const range = {
    pid,
    timezone: 'Europe/Kyiv',
    from: '2026-03-28',
    to: '2026-03-30',
  }
  const report = plainToInstance(GetJourneysDto, range)
  const sessions = plainToInstance(GetJourneySessionsDto, {
    ...range,
    step: 1,
    page: '/',
  })
  await controller.getJourneys(report, null, {})
  await controller.getJourneySessions(sessions, null, {})
  const [params] = analytics.getJourneys.mock.calls[0]
  expect(params).toMatchObject({
    groupFrom: '2026-03-27 22:00:00',
    groupTo: '2026-03-30 20:59:59',
  })
  expect(analytics.getJourneySessionsList.mock.calls[0][0]).toEqual(params)
})

it('retains the Journey API key scopes on both new routes', () => {
  for (const [controller, source] of [
    [AnalyticsController, 'query'],
    [ProjectV2Controller, 'params'],
  ] as const) {
    expect(
      Reflect.getMetadata(API_KEY_ACCESS, controller.prototype.getJourneys),
    ).toMatchObject({
      scope: 'analytics:read',
      source,
      field: 'pid',
      requires: [],
    })
    expect(
      Reflect.getMetadata(
        API_KEY_ACCESS,
        controller.prototype.getJourneySessions,
      ),
    ).toMatchObject({
      scope: 'analytics:read',
      source,
      field: 'pid',
      requires: ['analytics:read', 'events:read', 'errors:read'],
    })
  }
})

it('uses the first page view for all-time queries and retains the chart if details fail', async () => {
  const { analytics, service } = setup()
  analytics.getJourneyNodeDetails.mockRejectedValue(new Error('unavailable'))
  const { data } = await service.getJourneys(pid, { period: 'all' })
  expect(analytics.calculateTimeBucketForAllTime).toHaveBeenCalledWith(
    pid,
    'pageview',
  )
  expect(analytics.getJourneys).toHaveBeenCalledWith(
    expect.any(Object),
    '',
    3,
    20,
  )
  expect(data).toMatchObject({ journeys: [], nodeDetails: [], linkDetails: [] })
})

it('rejects unsupported journey bounds and partial date ranges', async () => {
  const dto = plainToInstance(V2JourneysQueryDto, {
    steps: '11',
    journeys: '4',
  })
  expect((await validate(dto)).map((error) => error.property).sort()).toEqual([
    'journeys',
    'steps',
  ])
  await expect(
    setup().service.getJourneys(pid, { from: '2026-05-01' }),
  ).rejects.toThrow(BadRequestException)
  const sessions = plainToInstance(V2JourneySessionsQueryDto, {
    page: '',
    step: 11,
    limit: '151',
    offset: '-1',
  })
  expect(
    (await validate(sessions)).map(({ property }) => property).sort(),
  ).toEqual(['limit', 'offset', 'page', 'step'])
})
