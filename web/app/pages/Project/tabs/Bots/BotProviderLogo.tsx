import {
  AmazonLogoIcon,
  OpenAiLogoIcon,
  RobotIcon,
} from '@phosphor-icons/react'
import { siAnthropic, siPerplexity } from 'simple-icons'

import { getFaviconUrl } from '~/utils/referrers'

const domains: Record<string, string> = {
  Ahrefs: 'ahrefs.com',
  Ai2: 'allenai.org',
  Algolia: 'algolia.com',
  Apple: 'apple.com',
  'Internet Archive': 'archive.org',
  Atlassian: 'atlassian.com',
  Baidu: 'baidu.com',
  Brave: 'brave.com',
  ByteDance: 'bytedance.com',
  Cloudflare: 'cloudflare.com',
  Cohere: 'cohere.com',
  'Common Crawl': 'commoncrawl.org',
  Coveo: 'coveo.com',
  DataForSEO: 'dataforseo.com',
  DeepSeek: 'deepseek.com',
  Diffbot: 'diffbot.com',
  Discord: 'discord.com',
  DuckDuckGo: 'duckduckgo.com',
  Firecrawl: 'firecrawl.dev',
  Google: 'google.com',
  Huawei: 'huawei.com',
  'Hugging Face': 'huggingface.co',
  HubSpot: 'hubspot.com',
  LinkedIn: 'linkedin.com',
  Meta: 'meta.com',
  Microsoft: 'microsoft.com',
  'Mistral AI': 'mistral.ai',
  Mojeek: 'mojeek.com',
  Pinterest: 'pinterest.com',
  Reddit: 'reddit.com',
  Semrush: 'semrush.com',
  Slack: 'slack.com',
  Telegram: 'telegram.org',
  'Together AI': 'together.ai',
  UptimeRobot: 'uptimerobot.com',
  Vercel: 'vercel.com',
  xAI: 'x.ai',
  Yahoo: 'yahoo.com',
  Yandex: 'yandex.com',
  'You.com': 'you.com',
}

const BotProviderLogo = ({ name }: { name: string }) => {
  const classes = 'size-4 shrink-0'
  if (name === 'OpenAI')
    return <OpenAiLogoIcon aria-hidden weight='bold' className={classes} />
  if (name === 'Amazon')
    return <AmazonLogoIcon aria-hidden weight='bold' className={classes} />
  if (name === 'Anthropic' || name === 'Perplexity') {
    const icon = name === 'Anthropic' ? siAnthropic : siPerplexity
    return (
      <svg
        aria-hidden
        viewBox='0 0 24 24'
        className={classes}
        fill='currentColor'
      >
        <path d={icon.path} />
      </svg>
    )
  }
  return Object.hasOwn(domains, name) ? (
    <img
      aria-hidden
      alt=''
      src={getFaviconUrl(domains[name])}
      loading='lazy'
      className='size-4 shrink-0 rounded-xs bg-white'
    />
  ) : (
    <RobotIcon aria-hidden className='size-4 shrink-0 text-gray-500' />
  )
}

export default BotProviderLogo
