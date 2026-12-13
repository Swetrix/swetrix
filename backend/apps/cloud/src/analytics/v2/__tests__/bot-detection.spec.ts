import { BotDetectionService } from '../../bot-detection.service'
import { AnalyticsService } from '../../analytics.service'
import { classifyBotUserAgent } from '../../utils/bot-classification'
import { getBotPagePath } from '../../utils/page-path'
import { clickhouse } from '../../../common/integrations/clickhouse'
import {
  BotsProtectionLevel,
  Project,
} from '../../../project/entity/project.entity'

jest.mock('../../../common/integrations/clickhouse', () => ({
  clickhouse: { insert: jest.fn().mockResolvedValue(undefined) },
}))
jest.mock('../../../common/utils', () => ({
  deriveKey: () => 'test',
  getIPDetails: () => ({ country: 'GB', isHosting: false }),
}))

const browser =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const project = {
  active: true,
  botsProtectionLevel: BotsProtectionLevel.BASIC,
} as Project
const detector = new BotDetectionService(null)
const input = {
  pid: 'testproject1',
  endpoint: 'pageview' as const,
  ip: '192.0.2.1',
  headers: { accept: '*/*', 'accept-language': 'en' },
  userAgent: 'Mozilla/5.0 (compatible; gptbot/1.2; +https://openai.com/gptbot)',
}

describe('Bot observations', () => {
  it.each([
    ['gptbot', 'GPTBot', 'OpenAI', 'ai_training'],
    ['GPTBot/1.0', 'GPTBot', 'OpenAI', 'ai_training'],
    ['OAI-SearchBot/1.0', 'OAI-SearchBot', 'OpenAI', 'ai_search'],
    ['ChatGPT-User/1.0', 'ChatGPT-User', 'OpenAI', 'ai_answer'],
    ['ClaudeBot/1.0', 'ClaudeBot', 'Anthropic', 'ai_training'],
    ['Claude-User/1.0', 'Claude-User', 'Anthropic', 'ai_answer'],
    ['Amzn-SearchBot/1.0', 'Amzn-SearchBot', 'Amazon', 'ai_search'],
    ['Amazonbot/1.0', 'Amazonbot', 'Amazon', 'ai_other'],
    ['Googlebot/2.1', 'Googlebot', 'Google', 'search_index'],
    ['UptimeRobot/2.0', 'UptimeRobot', 'UptimeRobot', 'fetcher'],
  ])('classifies %s', (ua, botName, botProvider, botPurpose) => {
    expect(classifyBotUserAgent(ua)).toEqual({
      botName,
      botProvider,
      botPurpose,
    })
  })

  it.each(['Applebot-Extended', 'Google-Extended'])(
    'excludes the robots.txt control token %s',
    (name) => {
      expect(classifyBotUserAgent(`${name}/1.0`)).toBeNull()
    },
  )

  it('recognizes the same agent when filtering is on or off', () => {
    const result = detector.detectForProject(project, input)
    expect(result.blocked).toBe(true)
    expect(result.bot).toEqual({
      botName: 'GPTBot',
      botPurpose: 'ai_training',
      botProvider: 'OpenAI',
      botReason: 'user_agent',
    })
    expect(
      detector.detectForProject(
        { ...project, botsProtectionLevel: BotsProtectionLevel.OFF },
        input,
      ),
    ).toEqual({ blocked: false, bot: result.bot })
  })

  it('honors trusted IPs and does not label ordinary browsers', () => {
    expect(
      detector.detectForProject(
        { ...project, ipWhitelist: ['192.0.2.0/24'] },
        input,
      ),
    ).toEqual({ blocked: false })
    expect(
      detector.detectForProject(project, { ...input, userAgent: browser }),
    ).toEqual({ blocked: false })
  })

  it('identifies a headless browser from its declared client', () => {
    expect(
      detector.detectForProject(project, {
        ...input,
        userAgent: browser.replace('Chrome/', 'HeadlessChrome/'),
      }).bot,
    ).toMatchObject({ botName: 'HeadlessChrome', botPurpose: 'automation' })
  })

  it('retains heuristic blocks without guessing a crawler identity', () => {
    const result = detector.detectForProject(
      { ...project, botsProtectionLevel: BotsProtectionLevel.STRICT },
      { ...input, userAgent: browser, headers: {} },
    )
    expect(result).toEqual({
      blocked: true,
      bot: {
        botReason: 'suspicious_headers',
        botName: '',
        botProvider: '',
        botPurpose: 'other',
      },
    })
  })

  it.each([
    ['pricing?campaign=private', '/pricing'],
    ['https://user:secret@example.org/path#fragment', '/path'],
    ['https://example.org/a/../docs?campaign=private', '/a/../docs'],
    ['/a/../docs', '/a/../docs'],
    ['https://example.org?campaign=private', '/'],
    ['https://example.org:bad/path', null],
    ['//example.org/path', null],
    ['mailto:user@example.org', null],
    ['#fragment', null],
  ])('records only the path for %s', (raw, expected) => {
    expect(getBotPagePath(raw)).toBe(expected)
  })

  it('writes only eligible blocked requests into bot_blocks', async () => {
    const lookup = jest.fn().mockResolvedValue(project)
    const service = Object.assign(Object.create(AnalyticsService.prototype), {
      projectService: { getRedisProject: lookup },
      botDetectionService: detector,
      logger: { warn: jest.fn() },
    })
    const check = () =>
      service.checkBot(
        input.pid,
        input.userAgent,
        { origin: 'https://example.org' },
        input.ip,
        null,
        'pricing?private=yes',
        input.endpoint,
      )
    await check()
    expect(clickhouse.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        table: 'bot_blocks',
        values: [
          expect.objectContaining({
            pg: '/pricing',
            endpoint: 'pageview',
            reason: 'user_agent',
            botName: 'GPTBot',
            cc: 'GB',
          }),
        ],
      }),
    )
    for (const override of [
      { active: false },
      { ipBlacklist: [input.ip] },
      { countryBlacklist: ['GB'] },
      { origins: ['other.example.org'] },
      { botsProtectionLevel: BotsProtectionLevel.OFF },
    ]) {
      lookup.mockResolvedValueOnce({ ...project, ...override })
      await check()
    }
    expect(clickhouse.insert).toHaveBeenCalledTimes(1)
  })
})
