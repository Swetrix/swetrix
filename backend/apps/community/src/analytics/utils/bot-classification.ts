import { UAParser } from '@ua-parser-js/pro-business'
import { Bots } from '@ua-parser-js/pro-business/extensions'
import { Extension } from '@ua-parser-js/pro-business/enums'
import {
  isAIAssistant,
  isAICrawler,
} from '@ua-parser-js/pro-business/bot-detection'

type BotPurpose =
  | 'ai_answer'
  | 'ai_search'
  | 'ai_training'
  | 'ai_other'
  | 'search_index'
  | 'crawler'
  | 'fetcher'
  | 'automation'
  | 'other'

export interface BotIdentity {
  botName: string
  botProvider: string
  botPurpose: BotPurpose
}

const providers: Record<string, string> = {
  AHREFS: 'Ahrefs',
  AI2: 'Ai2',
  ALGOLIA: 'Algolia',
  AMAZON: 'Amazon',
  ANTHROPIC: 'Anthropic',
  APPLE: 'Apple',
  ARCHIVEORG: 'Internet Archive',
  ATLASSIAN: 'Atlassian',
  BAIDU: 'Baidu',
  BRAVE: 'Brave',
  BYTEDANCE: 'ByteDance',
  CLOUDFLARE: 'Cloudflare',
  COHERE: 'Cohere',
  COMMON: 'Common Crawl',
  COVEO: 'Coveo',
  DATAFORSEO: 'DataForSEO',
  DEEPSEEK: 'DeepSeek',
  DIFFBOT: 'Diffbot',
  DISCORD: 'Discord',
  DUCKDUCKGO: 'DuckDuckGo',
  FIRECRAWL: 'Firecrawl',
  GOOGLE: 'Google',
  HUAWEI: 'Huawei',
  HUGGINGFACE: 'Hugging Face',
  HUBSPOT: 'HubSpot',
  LINKEDIN: 'LinkedIn',
  META: 'Meta',
  MICROSOFT: 'Microsoft',
  MISTRALAI: 'Mistral AI',
  MOJEEK: 'Mojeek',
  OPENAI: 'OpenAI',
  PERPLEXITY: 'Perplexity',
  PINTEREST: 'Pinterest',
  REDDIT: 'Reddit',
  SEMRUSH: 'Semrush',
  SLACK: 'Slack',
  TELEGRAM: 'Telegram',
  TOGETHER: 'Together AI',
  UPTIMEROBOT: 'UptimeRobot',
  VERCEL: 'Vercel',
  XAI: 'xAI',
  YAHOO: 'Yahoo',
  YANDEX: 'Yandex',
  YOU: 'You.com',
}

const { Crawler, Fetcher, CLI, Library } = Extension.BrowserName
const identities = new Map<string, { name: string; provider: string }>()
for (const group of [Crawler, Fetcher, CLI, Library]) {
  for (const [key, name] of Object.entries(group)) {
    identities.set(name.toLowerCase(), {
      name,
      provider: providers[key.split('_')[0]] || '',
    })
  }
}

const purposes: Record<string, BotPurpose> = {
  [Crawler.OPENAI_GPTBOT]: 'ai_training',
  [Crawler.ANTHROPIC_CLAUDE_BOT]: 'ai_training',
  [Crawler.COHERE_TRAINING_DATA_CRAWLER]: 'ai_training',
  [Crawler.OPENAI_SEARCH_BOT]: 'ai_search',
  [Crawler.ANTHROPIC_CLAUDE_SEARCHBOT]: 'ai_search',
  [Crawler.AMAZON_SEARCHBOT]: 'ai_search',
  [Crawler.PERPLEXITY_BOT]: 'ai_search',
  [Crawler.META_WEBINDEXER]: 'ai_search',
  [Fetcher.AMAZON_USER]: 'ai_answer',
  [Crawler.APPLE_BOT]: 'search_index',
  [Crawler.BRAVE_BOT]: 'search_index',
  [Crawler.GOOGLE_BOT]: 'search_index',
  [Crawler.GOOGLE_BOT_IMAGE]: 'search_index',
  [Crawler.GOOGLE_BOT_NEWS]: 'search_index',
  [Crawler.GOOGLE_BOT_VIDEO]: 'search_index',
  [Crawler.MICROSOFT_BINGBOT]: 'search_index',
  [Crawler.DUCKDUCKGO_BOT]: 'search_index',
  [Crawler.BAIDU_SPIDER]: 'search_index',
  [Crawler.YANDEX_BOT]: 'search_index',
  [Crawler.COMMON_CRAWL_CCBOT]: 'crawler',
  [Crawler.GOOGLE_OTHER]: 'crawler',
  [Crawler.GOOGLE_OTHER_IMAGE]: 'crawler',
  [Crawler.GOOGLE_OTHER_VIDEO]: 'crawler',
}

export function classifyBotUserAgent(userAgent: string): BotIdentity | null {
  if (!userAgent) return null

  const bareName =
    userAgent.length < 80 && identities.get(userAgent.toLowerCase())
  const parser = new UAParser(
    bareName ? `${bareName.name}/1.0` : userAgent,
    Bots,
  )
  const { name, type } = parser.getBrowser()
  if (
    !name ||
    name === CLI.LYNX ||
    name === CLI.ELINKS ||
    !['crawler', 'fetcher', 'cli', 'library'].includes(type)
  ) {
    return null
  }

  const identity = identities.get(name.toLowerCase())
  const botName = identity?.name || name
  if (
    botName === Crawler.APPLE_BOT_EXTENDED ||
    botName === Crawler.GOOGLE_EXTENDED
  )
    return null
  let botPurpose = purposes[botName]
  if (!botPurpose) {
    if (type === 'cli' || type === 'library') {
      botPurpose = 'automation'
    } else {
      const result = parser.getResult()
      if (isAIAssistant(result)) botPurpose = 'ai_answer'
      else if (isAICrawler(result)) botPurpose = 'ai_other'
      else botPurpose = type === 'crawler' ? 'crawler' : 'fetcher'
    }
  }

  return { botName, botProvider: identity?.provider || '', botPurpose }
}
