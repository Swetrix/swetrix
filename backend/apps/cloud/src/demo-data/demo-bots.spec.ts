import dayjs from 'dayjs'
import { DemoDataService } from './demo-data.service'
import { clickhouse } from '../common/integrations/clickhouse'
import { redis } from '../common/constants'

jest.mock('../common/constants', () => ({
  redis: { get: jest.fn(), set: jest.fn() },
}))
jest.mock('../common/integrations/clickhouse', () => ({
  clickhouse: { insert: jest.fn(), query: jest.fn() },
}))

describe('demo bot traffic', () => {
  it('fills an existing demo and resumes a partial write without duplicating observations', async () => {
    const service: DemoDataService = Object.create(DemoDataService.prototype)
    const to = dayjs.utc('2026-12-08T12:00:00Z')
    const seen = new Set<number>()
    const providers = new Set<string>()
    const purposes = new Set<string>()
    const days = new Set<string>()
    const outcomes = new Set<string>()
    let failOnce = true
    jest.mocked(redis.get).mockResolvedValue(null)
    jest.mocked(clickhouse.query).mockImplementation(
      async () =>
        ({
          json: async () => Array.from(seen, (timestamp) => ({ timestamp })),
        }) as any,
    )
    jest
      .mocked(clickhouse.insert)
      .mockImplementation(async ({ table, values }) => {
        if (table === 'sessions') return {} as any
        if (table === 'bot_blocks' && failOnce) {
          failOnce = false
          throw new Error('Interrupted write')
        }
        outcomes.add(table)
        for (const row of values as Record<string, string>[]) {
          const timestamp = dayjs.utc(row.created).unix()
          expect(seen.has(timestamp)).toBe(false)
          seen.add(timestamp)
          days.add(row.created.slice(0, 10))
          providers.add(row.botProvider)
          purposes.add(row.botPurpose)
        }
        return {} as any
      })
    await expect(service['generateBotTraffic'](to)).rejects.toThrow(
      'Interrupted write',
    )
    expect(redis.set).not.toHaveBeenCalled()
    await service['generateBotTraffic'](to)
    expect(days.size).toBeGreaterThanOrEqual(90)
    expect([...providers]).toEqual(
      expect.arrayContaining(['Anthropic', 'OpenAI', 'Amazon', 'Google']),
    )
    expect([...purposes]).toEqual(
      expect.arrayContaining([
        'ai_answer',
        'ai_training',
        'ai_search',
        'search_index',
      ]),
    )
    expect(outcomes).toEqual(new Set(['events', 'bot_blocks']))
    expect(redis.set).toHaveBeenCalledWith(
      'demo-data:last-bot-traffic-at',
      to.unix(),
    )
  })
})
