import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { clickhouse } from '../../../common/integrations/clickhouse'
import { AnalyticsService } from '../../analytics.service'
import { AnalyticsV2Service } from '../analytics-v2.service'
import { V2CaptchaSummaryDto } from '../dto/captcha.dto'

jest.mock('../../../common/integrations/clickhouse', () => ({
  clickhouse: { query: jest.fn() },
}))

describe('CAPTCHA summary', () => {
  it.each([
    { includeBreakdowns: 'false', queries: 2 },
    { includeBreakdowns: 'true', queries: 6 },
    { includeBreakdowns: undefined, queries: 6 },
  ])(
    'includes distributions according to $includeBreakdowns',
    async ({ includeBreakdowns, queries }) => {
      const service = new AnalyticsV2Service(
        Object.create(AnalyticsService.prototype),
        {} as never,
      )
      const query = jest.mocked(clickhouse.query).mockReset()
      query.mockImplementation(
        async ({ query: sql }) =>
          ({
            json: async () => ({
              data: sql.includes('as generated')
                ? [{ generated: 10, passed: 5 }]
                : [{ name: '3', count: 5 }],
            }),
          }) as never,
      )
      const dto = plainToInstance(V2CaptchaSummaryDto, { includeBreakdowns })
      expect(await validate(dto)).toEqual([])
      const { data } = await service.getCaptchaSummary('testproject1', dto)

      expect(query).toHaveBeenCalledTimes(queries)
      for (const period of [data.current, data.previous]) {
        expect(period).toMatchObject({ generated: 10, passed: 5, passRate: 50 })
        if (includeBreakdowns === 'false') {
          expect(period).not.toHaveProperty('difficulty')
          expect(period).not.toHaveProperty('solveTime')
        } else {
          expect(period).toMatchObject({
            difficulty: [{ name: '3', count: 5 }],
            solveTime: [{ name: '3', count: 5 }],
          })
        }
      }
    },
  )

  it('rejects an invalid opt-out value', async () => {
    const dto = plainToInstance(V2CaptchaSummaryDto, {
      includeBreakdowns: 'no',
    })
    expect(await validate(dto)).toMatchObject([
      { property: 'includeBreakdowns' },
    ])
  })
})
