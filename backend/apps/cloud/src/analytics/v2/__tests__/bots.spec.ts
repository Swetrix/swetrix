import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { API_KEY_ACCESS } from '../../../api-key/api-key.types'
import { clickhouse } from '../../../common/integrations/clickhouse'
import { AnalyticsService } from '../../analytics.service'
import { buildBotQueries } from '../../bot-report'
import { TimeBucketType } from '../../dto/getData.dto'
import { AnalyticsV2Service } from '../analytics-v2.service'
import { BotsV2Controller } from '../controllers/bots-v2.controller'
import { V2BotsBreakdownDto } from '../dto/bots.dto'

jest.mock('../../../common/integrations/clickhouse', () => ({
  clickhouse: { query: jest.fn() },
}))
jest.mock('../../../common/utils', () => ({
  deriveKey: () => 'test-secret',
}))

const pid = 'testproject1'
const query = clickhouse.query as jest.Mock
const service = new AnalyticsV2Service(
  Object.create(AnalyticsService.prototype),
  null,
)
const respond = (data: object[], totals?: object) =>
  query.mockResolvedValueOnce({ json: async () => ({ data, totals }) })

afterEach(() => {
  query.mockReset()
  jest.useRealTimers()
})

it('checks project access before every bot panel read', async () => {
  const assertReadAccess = jest.fn().mockRejectedValue(new Error('denied'))
  const controller = new BotsV2Controller(
    { assertReadAccess } as unknown as AnalyticsV2Service,
    { log: jest.fn() } as never,
  )
  for (const handler of [
    'getSummary',
    'getTimeseries',
    'getBreakdown',
    'getReferrals',
  ] as const) {
    expect(
      Reflect.getMetadata(API_KEY_ACCESS, controller[handler]),
    ).toMatchObject({
      scope: 'analytics:read',
      source: 'params',
      field: 'pid',
    })
    await expect(
      controller[handler]({ pid }, { dimension: 'pages' }, 'viewer', {
        'x-password': 'secret',
      }),
    ).rejects.toThrow('denied')
    expect(assertReadAccess).toHaveBeenCalledWith(pid, 'viewer', 'secret')
  }
})

it('validates dimensions and inherited bot filters', async () => {
  const invalid = plainToInstance(V2BotsBreakdownDto, {
    dimension: 'other',
    country: 'A',
    filters: [],
    scope: 'unknown',
    timeBucket: 'week',
  })
  expect(
    (await validate(invalid)).map(({ property }) => property).sort(),
  ).toEqual(['country', 'dimension', 'filters', 'scope', 'timeBucket'])
  const valid = plainToInstance(V2BotsBreakdownDto, { dimension: 'providers' })
  expect(await validate(valid)).toEqual([])
})

it('rejects invalid dashboard filters before querying bot data', async () => {
  const filter = { dimension: 'provider', operator: 'is', value: 'OpenAI' }
  for (const filters of [
    'invalid JSON',
    JSON.stringify([{ ...filter, dimension: 'browser' }]),
    JSON.stringify([{ ...filter, operator: 'invalid' }]),
    JSON.stringify([{ ...filter, value: [] }]),
    JSON.stringify([{ ...filter, value: Array(101).fill('Google') }]),
    JSON.stringify(Array(101).fill(filter)),
  ]) {
    await expect(service.getBotSummary(pid, { filters })).rejects.toMatchObject(
      {
        status: 422,
      },
    )
  }
  expect(query).not.toHaveBeenCalled()
})

it('requests only the selected dimension with the same scoped date range as summary', async () => {
  const { botBreakdownQuery, botSummaryQuery } = buildBotQueries()
  const filters = {
    scope: 'ai' as const,
    provider: 'OpenAI',
    page: '/docs',
    country: 'US',
    timezone: 'Asia/Kathmandu',
    from: '2026-12-08',
    to: '2026-12-08',
  }
  respond([{ name: 'GPTBot', requests: '2', blocked: '1' }], { requests: '4' })
  const breakdown = await service.getBotBreakdown(pid, {
    ...filters,
    dimension: 'bots',
  })
  expect(breakdown.data).toEqual([{ name: 'GPTBot', count: 2, blocked: 1 }])
  expect(breakdown.meta).toMatchObject({ pid, dimension: 'bots', requests: 4 })
  respond([{ requests: 4, blocked: 1, ai: 4 }])
  const summary = await service.getBotSummary(pid, filters)
  expect(summary.data).toEqual({ total: 4, blocked: 1, allowed: 3, ai: 4 })
  expect(query.mock.calls.map(([call]) => call.query)).toEqual([
    botBreakdownQuery('bots'),
    botSummaryQuery,
  ])
  for (const [call] of query.mock.calls) {
    expect(call.query_params).toMatchObject({
      pid,
      scope: 'ai',
      provider: 'OpenAI',
      page: '/docs',
      country: 'US',
      from: '2026-12-07 18:15:00',
      to: '2026-12-08 18:14:59',
    })
  }
})

it('limits first-observation lookups to the all-time chart and fetches AI referrals independently', async () => {
  jest.useFakeTimers()
  jest.setSystemTime(new Date('2026-12-12T12:00:00Z'))
  const appliedFilters = [
    { dimension: 'provider', operator: 'contains' as const, value: 'open' },
    { dimension: 'page', operator: 'is_not' as const, value: "/user's page" },
    { dimension: 'country', operator: 'is' as const, value: ['US', 'FR'] },
  ]
  const queries = buildBotQueries(appliedFilters)
  const filters = {
    filters: JSON.stringify(appliedFilters),
    period: 'all',
    timezone: 'Etc/GMT',
    scope: 'ai' as const,
    timeBucket: TimeBucketType.MINUTE,
  }
  respond([])
  const summary = await service.getBotSummary(pid, filters)
  expect(summary.meta.appliedFilters).toEqual(appliedFilters)
  respond([])
  await service.getBotBreakdown(pid, { ...filters, dimension: 'pages' })
  respond([{ firstCreated: '2026-12-01T00:00:00Z' }])
  respond([])
  const chart = await service.getBotTimeseries(pid, filters)
  expect(chart.meta.timeBucket).toBe('day')
  expect(chart.data.x).toHaveLength(12)
  expect(chart.data.allowed).toEqual(Array(12).fill(0))
  respond([{ provider: 'OpenAI', sessions: '2' }])
  expect((await service.getBotReferrals(pid, filters)).data).toEqual([
    { provider: 'OpenAI', sessions: 2 },
  ])
  expect(
    (await service.getBotReferrals(pid, { ...filters, purpose: 'ai_search' }))
      .data,
  ).toEqual([])
  const purpose = {
    ...filters,
    filters: JSON.stringify([
      { dimension: 'purpose', operator: 'contains_not', value: 'training' },
    ]),
  }
  expect((await service.getBotReferrals(pid, purpose)).data).toEqual([])
  expect(query.mock.calls.map(([call]) => call.query)).toEqual([
    queries.botSummaryQuery,
    queries.botBreakdownQuery('pages'),
    queries.firstBotObservationQuery,
    queries.botTimeseriesQuery,
    queries.aiReferralsQuery,
  ])
  for (const [call] of query.mock.calls) {
    expect(call.query).not.toContain("/user's page")
    expect(call.query_params).toMatchObject(queries.params)
    expect(Object.values(call.query_params)).toEqual(
      expect.arrayContaining(['open', "/user's page", 'US', 'FR']),
    )
  }
  respond([])
  respond([])
  await service.getBotTimeseries(pid, purpose)
  expect(query.mock.calls.at(-2)[0].query_params.includeReferrals).toBe(0)
})
