import { clickhouse } from '../../../common/integrations/clickhouse'
import { AnalyticsService } from '../../analytics.service'
import { AnalyticsV2Service } from '../analytics-v2.service'

jest.mock('../../../common/integrations/clickhouse', () => ({
  clickhouse: { query: jest.fn() },
}))

const pid = 'testproject1'
const metrics = JSON.stringify([
  { customEventName: 'order', metricKey: 'total', metaValueType: 'float' },
])
const analytics = Object.create(AnalyticsService.prototype) as AnalyticsService
const service = new AnalyticsV2Service(analytics, {} as never)
const query = jest.mocked(clickhouse.query)
const rows = (data: unknown[]) => {
  query.mockResolvedValueOnce({ json: async () => ({ data }) } as never)
}

describe('custom event metrics', () => {
  afterEach(() => {
    jest.useRealTimers()
    jest.clearAllMocks()
  })

  it('uses the resolved UTC day and disjoint comparison dates, including session filters', async () => {
    rows([{ sortOrder: 2, key: 'total', sum: 13.5, avg: 4.5 }])
    const result = await service.getTrafficCustomMetrics(pid, {
      metrics,
      from: '2026-07-12',
      to: '2026-07-12',
      timezone: 'Europe/Rome',
      filters: JSON.stringify([
        { dimension: 'entry_page', operator: 'is', value: '/pricing' },
      ]),
    })
    const call = query.mock.calls[0][0]
    expect(call.query_params).toMatchObject({
      pid,
      customEventName: 'order',
      metricKey: 'total',
      qf_0_0: '/pricing',
      groupFrom: '2026-07-11 22:00:00',
      groupTo: '2026-07-12 21:59:59',
      previousFrom: '2026-07-10 22:00:00',
      previousTo: '2026-07-11 21:59:59',
    })
    const [current, previous] = call.query.split('UNION ALL')
    expect(current).toContain('BETWEEN {groupFrom:String} AND {groupTo:String}')
    expect(previous).toContain(
      'BETWEEN {previousFrom:String} AND {previousTo:String}',
    )
    expect(previous).not.toContain('{groupFrom:String}')
    expect(previous).not.toContain('{groupTo:String}')
    expect(result.data).toEqual([
      {
        key: 'total',
        current: { sum: 0, avg: 0 },
        previous: { sum: 13.5, avg: 4.5 },
      },
    ])
  })

  it('keeps the resolved bucket boundary for rolling periods and accepts unordered results', async () => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-08-23T14:37:42Z'))
    rows([
      { sortOrder: 2, key: 'total', sum: 12, avg: 6 },
      { sortOrder: 1, key: 'total', sum: 21, avg: 7 },
    ])
    const result = await service.getTrafficCustomMetrics(pid, {
      metrics,
      period: '1h',
      timezone: 'Etc/GMT',
    })
    expect(query.mock.calls[0][0].query_params).toMatchObject({
      groupFrom: '2026-08-23 13:37:00',
      groupTo: '2026-08-23 14:37:42',
      previousFrom: '2026-08-23 12:36:17',
      previousTo: '2026-08-23 13:36:59',
    })
    expect(result.data).toEqual([
      {
        key: 'total',
        current: { sum: 21, avg: 7 },
        previous: { sum: 12, avg: 6 },
      },
    ])
  })

  it('does not request a previous period for all-time metrics', async () => {
    rows([])
    const result = await analytics.getMetaResults(
      pid,
      analytics.parseMetrics(metrics),
      '',
      {
        params: {
          groupFrom: '2025-01-01 00:00:00',
          groupTo: '2026-01-01 00:00:00',
        },
      },
      'all',
    )
    expect(query.mock.calls[0][0].query).not.toContain('UNION ALL')
    expect(result).toEqual([])
  })
})
