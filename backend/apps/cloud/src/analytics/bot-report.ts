import type { Dayjs } from 'dayjs'
import type { TimeBucketType } from './dto/getData.dto'

export const botBucketFormats: Record<TimeBucketType, string> = {
  minute: '%F %H:%i:00',
  hour: '%F %H:00:00',
  day: '%F',
  month: '%Y-%m',
  year: '%Y',
}

const allowedBotEvents = `type IN ('pageview', 'custom_event', 'error', 'outbound') AND botReason != ''`

const pagePathColumns = `
  trimBoth(ifNull(pg, '')) AS recordedPage,
  splitByRegexp('[?#]', recordedPage, 2)[1] AS rawPath,
  substringUTF8(multiIf(
    rawPath = '' OR startsWith(rawPath, '//') OR position(recordedPage, char(92)) > 0, '',
    match(rawPath, '(?i)^https?://[^/[:space:]]+'), if(path(rawPath) = '', '/', path(rawPath)),
    startsWith(rawPath, '/'), rawPath,
    match(rawPath, '^[A-Za-z][A-Za-z0-9+.-]*:'), '',
    concat('/', rawPath)
  ), 1, 2048) AS pagePath
`

const countryCode = `ifNull(toStringCutToZero(cc), '')`

const matchesPageAndCountry = `
  ({page:String} = '' OR pagePath = {page:String})
  AND ({country:String} = '' OR ${countryCode} = {country:String})
`

const matchesBot = `
  ({scope:String} != 'ai' OR startsWith(botPurpose, 'ai_'))
  AND ({purpose:String} = '' OR botPurpose = {purpose:String})
  AND ({provider:String} = '' OR botProvider = {provider:String})
`

const referralColumns = `
  lower(domainRFC(ifNull(ref, ''))) AS refHost,
    arrayFirst(source -> refHost = source.1 OR endsWith(refHost, concat('.', source.1)), [
      ('chatgpt.com', 'OpenAI'), ('chat.openai.com', 'OpenAI'), ('claude.ai', 'Anthropic'),
      ('perplexity.ai', 'Perplexity'), ('gemini.google.com', 'Google'), ('copilot.microsoft.com', 'Microsoft')
    ]).2 AS assistantProvider,
    coalesce(sid, psid) AS sessionId
`

const referredPageview = `
  type = 'pageview' AND botReason = '' AND sessionId != 0 AND ref IS NOT NULL
  AND assistantProvider != '' AND ({provider:String} = '' OR assistantProvider = {provider:String})
`

export const firstBotObservationQuery = `
  SELECT minOrNull(firstSeen) AS firstCreated FROM (
    WITH ${pagePathColumns}
    SELECT minOrNull(created) AS firstSeen FROM bot_blocks
    WHERE pid = {pid:FixedString(12)} AND ${matchesPageAndCountry} AND ${matchesBot}
    UNION ALL
    WITH ${pagePathColumns}, ${referralColumns}
    SELECT minOrNull(created) AS firstSeen FROM events
    WHERE pid = {pid:FixedString(12)} AND ${matchesPageAndCountry}
      AND (({scope:String} != 'blocked' AND ${allowedBotEvents} AND ${matchesBot})
        OR ({includeReferrals:UInt8} AND ${referredPageview}))
  )
`

const conditions = `
  pid = {pid:FixedString(12)}
  AND created BETWEEN toDateTime({from:String}, 'UTC') AND toDateTime({to:String}, 'UTC')
  AND ${matchesBot}
`

export const aiReferralsQuery = `
  WITH ${pagePathColumns}, ${referralColumns}
  SELECT assistantProvider AS provider, uniqExact(sessionId) AS sessions
  FROM events
  WHERE pid = {pid:FixedString(12)} AND ${referredPageview} AND ${matchesPageAndCountry}
    AND created BETWEEN toDateTime({from:String}, 'UTC') AND toDateTime({to:String}, 'UTC')
  GROUP BY assistantProvider
  ORDER BY sessions DESC, provider
`

export interface BotReferral {
  provider: string
  sessions: number
}

export const botReportQuery = `
  WITH observations AS (
    SELECT created, botName, botProvider, botPurpose, pg, cc, reason, 1 AS wasBlocked
    FROM bot_blocks WHERE ${conditions}
    UNION ALL
    SELECT created, botName, botProvider, botPurpose, pg, cc, '' AS reason, 0 AS wasBlocked
    FROM events WHERE ${conditions} AND {scope:String} != 'blocked' AND ${allowedBotEvents}
  ),
  ${pagePathColumns}
  SELECT
    dimension.1 AS kind, dimension.2 AS name,
    count() AS requests, sum(wasBlocked) AS blocked, countIf(startsWith(botPurpose, 'ai_')) AS ai,
    countIf(botPurpose = 'ai_answer') AS aiAnswer, countIf(botPurpose = 'ai_search') AS aiSearch,
    countIf(botPurpose = 'ai_training') AS aiTraining, countIf(botPurpose = 'ai_other') AS aiOther
  FROM observations
  ARRAY JOIN [
    ('summary', 'total'),
    ('chart', formatDateTime(created, {bucketFormat:String}, {timezone:String})),
    ('providers', botProvider), ('purposes', botPurpose), ('bots', botName),
    ('countries', ${countryCode}), ('pages', pagePath),
    ('reasons', reason)
  ] AS dimension
  WHERE dimension.2 != '' AND ${matchesPageAndCountry}
  GROUP BY kind, name
  QUALIFY kind = 'chart' OR row_number() OVER (PARTITION BY kind ORDER BY requests DESC, name) <= 20
  ORDER BY kind, requests DESC, name
`

type RankingKind =
  | 'providers'
  | 'purposes'
  | 'bots'
  | 'countries'
  | 'pages'
  | 'reasons'

export interface BotReportRow {
  kind: RankingKind | 'chart' | 'summary'
  name: string
  requests: number
  blocked: number
  ai: number
  aiAnswer: number
  aiSearch: number
  aiTraining: number
  aiOther: number
}

export function getBotSubdayAxis(
  from: Dayjs,
  to: Dayjs,
  bucket: 'hour' | 'minute',
  timezone: string,
) {
  const format =
    bucket === 'hour' ? 'YYYY-MM-DD HH:00:00' : 'YYYY-MM-DD HH:mm:00'
  const label = (date: Dayjs) => date.tz(timezone).format(format)
  const labels = new Set([label(from)])
  const minutes = bucket === 'hour' ? from.tz(timezone).minute() : 0
  const start = from.startOf('minute').subtract(minutes, 'minute')
  for (
    let cursor = start.add(1, bucket);
    cursor.valueOf() <= to.valueOf();
    cursor = cursor.add(1, bucket)
  ) {
    labels.add(label(cursor))
  }
  labels.add(label(to))
  return [...labels]
}

export function formatBotReport(
  rows: BotReportRow[],
  x: string[],
  timeBucket: TimeBucketType,
) {
  const summary = { total: 0, ai: 0, blocked: 0, allowed: 0 }
  const zeros = (): number[] => Array(x.length).fill(0)
  const chart = {
    x,
    allowed: zeros(),
    blocked: zeros(),
    aiAnswer: zeros(),
    aiSearch: zeros(),
    aiTraining: zeros(),
    aiOther: zeros(),
  }
  const positions = new Map(x.map((date, index) => [date, index]))
  const rankings: Record<
    RankingKind,
    { name: string; count: number; blocked: number }[]
  > = {
    providers: [],
    purposes: [],
    bots: [],
    countries: [],
    pages: [],
    reasons: [],
  }

  for (const row of rows) {
    const count = Number(row.requests)
    const blocked = Number(row.blocked)
    if (row.kind === 'summary') {
      summary.total = count
      summary.ai = Number(row.ai)
      summary.blocked = blocked
      summary.allowed = count - blocked
    } else if (row.kind === 'chart') {
      const index = positions.get(row.name)
      if (index !== undefined) {
        chart.allowed[index] = count - blocked
        chart.blocked[index] = blocked
        chart.aiAnswer[index] = Number(row.aiAnswer)
        chart.aiSearch[index] = Number(row.aiSearch)
        chart.aiTraining[index] = Number(row.aiTraining)
        chart.aiOther[index] = Number(row.aiOther)
      }
    } else {
      rankings[row.kind].push({ name: row.name, count, blocked })
    }
  }

  return { summary, chart, ...rankings, timeBucket }
}
