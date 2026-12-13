import { AiService } from './ai.service'
import { AnalyticsService } from '../analytics/analytics.service'
import { TimeBucketType } from '../analytics/dto/getData.dto'
import { clickhouse } from '../common/integrations/clickhouse'

jest.mock('ai', () => ({}))
jest.mock('@ai-sdk/openai', () => ({}))
jest.mock('ioredis', () =>
  jest.requireActual('../analytics/v2/__tests__/ioredis.stub'),
)
jest.mock('../common/integrations/clickhouse', () => ({
  clickhouse: { query: jest.fn() },
}))

describe('Copilot analytics time buckets', () => {
  const logger = { log: jest.fn(), error: jest.fn() }
  const getAnalyticsData = jest.fn()
  const service: AiService = Object.assign(Object.create(AiService.prototype), {
    analyticsService: AnalyticsService.prototype,
    logger,
    getAnalyticsData,
  })

  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers().setSystemTime(new Date('2026-12-11T08:04:44Z'))
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('uses hourly data for yesterday and keeps the whole local day', async () => {
    await service['getData'](
      'testproject1',
      { dataType: 'analytics', period: 'yesterday', timeBucket: 'day' },
      'Asia/Kathmandu',
    )

    expect(getAnalyticsData).toHaveBeenCalledWith(
      'testproject1',
      '2026-12-09 18:15:00',
      '2026-12-10 18:14:59',
      TimeBucketType.HOUR,
      'Asia/Kathmandu',
      [],
    )
    expect(logger.error).not.toHaveBeenCalled()
  })

  it.each([
    [{ period: 'today', timeBucket: 'month' }, TimeBucketType.HOUR],
    [{ period: '1d', timeBucket: 'minute' }, TimeBucketType.HOUR],
    [{ period: '7d', timeBucket: 'day' }, TimeBucketType.DAY],
    [{ period: '4w', timeBucket: 'hour' }, TimeBucketType.DAY],
    [{ period: '1h' }, TimeBucketType.MINUTE],
    [{ period: '3M', timeBucket: 'month' }, TimeBucketType.MONTH],
    [{ period: '12M', timeBucket: 'hour' }, TimeBucketType.DAY],
    [{ period: '24M', timeBucket: 'day' }, TimeBucketType.MONTH],
    [
      { from: '2026-10-01', to: '2026-10-31', timeBucket: 'minute' },
      TimeBucketType.DAY,
    ],
  ] as const)('resolves %j to %s', async (range, bucket) => {
    await service['getData'](
      'testproject1',
      { dataType: 'analytics', ...range },
      'UTC',
    )

    expect(getAnalyticsData.mock.calls[0]?.[3]).toBe(bucket)
    expect(clickhouse.query).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('includes the first event when resolving an all-time request', async () => {
    jest.mocked(clickhouse.query).mockResolvedValueOnce({
      json: async () => ({ data: [{ firstCreated: '2026-12-09T08:00:00Z' }] }),
    } as Awaited<ReturnType<typeof clickhouse.query>>)
    await service['getData'](
      'testproject1',
      { dataType: 'analytics', period: 'all', timeBucket: 'minute' },
      'UTC',
    )

    expect(clickhouse.query).toHaveBeenCalledWith(
      expect.objectContaining({
        query_params: { pid: 'testproject1', types: ['pageview'] },
      }),
    )
    expect(getAnalyticsData.mock.calls[0].slice(1, 4)).toEqual([
      '2026-12-09 08:00:00',
      '2026-12-11 08:04:44',
      TimeBucketType.HOUR,
    ])
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('still rejects reversed dates', async () => {
    const result = await service['getData'](
      'testproject1',
      {
        dataType: 'analytics',
        from: '2026-12-11',
        to: '2026-12-10',
        timeBucket: 'day',
      },
      'UTC',
    )

    expect(result).toEqual({ error: 'Failed to fetch data' })
    expect(getAnalyticsData).not.toHaveBeenCalled()
  })
})
