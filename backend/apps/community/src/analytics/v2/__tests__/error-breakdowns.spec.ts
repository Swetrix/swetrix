import { BadRequestException } from '@nestjs/common'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { clickhouse } from '../../../common/integrations/clickhouse'
import { AnalyticsService } from '../../analytics.service'
import { TimeBucketType } from '../../dto/getData.dto'
import { AnalyticsV2Service } from '../analytics-v2.service'
import { V2ErrorBreakdownDto, V2ErrorDetailQueryDto } from '../dto/entities.dto'

jest.mock('../../../common/integrations/clickhouse', () => ({
  clickhouse: { query: jest.fn() },
}))

const pid = 'testproject1'
const eid = 'ab'.repeat(16)
const query = clickhouse.query as jest.Mock
const analytics: AnalyticsService = Object.create(AnalyticsService.prototype)
const service = new AnalyticsV2Service(analytics, null)

afterEach(() => {
  query.mockReset()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

it.each(['false', 'true', undefined])(
  'includes error breakdowns according to includeBreakdowns=%s',
  async (includeBreakdowns) => {
    const params = { pg: [{ name: '/docs', count: 1 }] }
    const generateParams = jest
      .spyOn(analytics, 'generateParams')
      .mockResolvedValue(params)
    query.mockImplementation(async ({ query: sql }) => ({
      json: async () => ({
        data: sql.includes('subquery.eid') ? [{ eid }] : [],
      }),
    }))

    const dto = plainToInstance(V2ErrorDetailQueryDto, { includeBreakdowns })
    expect(await validate(dto)).toEqual([])
    const { data } = await service.getErrorDetails(pid, eid, dto)
    expect(data).toMatchObject({
      details: { eid },
      metadata: [],
      chart: { x: expect.any(Array) },
    })
    if (includeBreakdowns === 'false') {
      expect(generateParams).not.toHaveBeenCalled()
      expect(data).not.toHaveProperty('params')
    } else {
      expect(generateParams).toHaveBeenCalledTimes(1)
      expect(data).toHaveProperty('params', params)
    }
  },
)

it('counts affected users and occurrences in the selected error period', async () => {
  query.mockImplementation(async ({ query: sql, query_params: args }) => {
    if (sql.includes('AS first_seen')) {
      expect(sql).toContain('uniqExact(profileId) AS users')
      expect(sql).toContain(
        'created BETWEEN {groupFrom:String} AND {groupTo:String}',
      )
      expect(args).toMatchObject({
        pid,
        eid,
        groupFrom: '2026-12-04 00:00:00',
        groupTo: '2026-12-05 23:59:59',
      })
      return { json: async () => ({ data: [{ count: 3, users: 2 }] }) }
    }
    return {
      json: async () => ({
        data: sql.includes('subquery.eid') ? [{ eid }] : [],
      }),
    }
  })
  const { data } = await service.getErrorDetails(pid, eid, {
    from: '2026-12-04T00:00:00Z',
    to: '2026-12-05T23:59:59Z',
    includeBreakdowns: false,
  })
  expect(data).toMatchObject({ details: { eid, count: 3, users: 2 } })
})

it('still rejects a missing error when breakdowns are disabled', async () => {
  query.mockResolvedValue({ json: async () => ({ data: [] }) })
  await expect(
    service.getErrorDetails(pid, eid, { includeBreakdowns: false }),
  ).rejects.toThrow(BadRequestException)
})

it('limits a single breakdown to the requested error and the detail chart period', async () => {
  jest.useFakeTimers()
  jest.setSystemTime(new Date('2026-12-12T12:00:00Z'))
  query.mockResolvedValue({
    json: async () => ({
      data: [{ value: '/docs', occurrences: 3, __total: 1 }],
    }),
  })
  const dto = plainToInstance(V2ErrorBreakdownDto, {
    eid,
    dimension: 'page',
    period: '7d',
    timezone: 'Etc/GMT',
    timeBucket: TimeBucketType.DAY,
  })
  expect(await validate(dto)).toEqual([])
  const { data, meta } = await service.getBreakdown(pid, dto, 'errors')
  expect(data).toEqual([{ value: '/docs', occurrences: 3 }])
  expect(meta).toMatchObject({ pid, eid, dimension: 'page' })
  const [request] = query.mock.calls[0]
  expect(request.query).toContain('eid = {v2_eid:FixedString(32)}')
  expect(request.query).not.toContain(eid)
  expect(request.query_params).toMatchObject({
    pid,
    v2_eid: eid,
    groupFrom: '2026-12-05 00:00:00',
  })

  await service.getBreakdown(pid, { dimension: 'page' }, 'errors')
  expect(query.mock.calls[1][0].query).not.toContain('v2_eid')
})

it('rejects invalid group identifiers and opt-outs', async () => {
  const breakdown = plainToInstance(V2ErrorBreakdownDto, {
    dimension: 'page',
    eid: 'invalid',
  })
  expect(await validate(breakdown)).toMatchObject([{ property: 'eid' }])
  const details = plainToInstance(V2ErrorDetailQueryDto, {
    includeBreakdowns: 'no',
  })
  expect(await validate(details)).toMatchObject([
    { property: 'includeBreakdowns' },
  ])
})
