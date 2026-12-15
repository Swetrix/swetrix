import type { Dayjs } from 'dayjs'
import type { TimeBucketType } from './dto/getData.dto'
import type { V2Filter } from './v2/query/filters.translator'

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

const counts = 'count() AS requests, sum(wasBlocked) AS blocked'
const aiCount = "countIf(startsWith(botPurpose, 'ai_')) AS ai"
const aiPurposeCounts = `
  countIf(botPurpose = 'ai_answer') AS aiAnswer, countIf(botPurpose = 'ai_search') AS aiSearch,
  countIf(botPurpose = 'ai_training') AS aiTraining, countIf(botPurpose = 'ai_other') AS aiOther
`
const bucket =
  'formatDateTime(created, {bucketFormat:String}, {timezone:String})'
const breakdownColumns = {
  providers: 'botProvider',
  purposes: 'botPurpose',
  bots: 'botName',
  countries: countryCode,
  pages: 'pagePath',
  reasons: 'reason',
}

export type BotDimension = keyof typeof breakdownColumns
export const botDimensions = Object.keys(breakdownColumns) as BotDimension[]

const referralColumns = `
  lower(domainRFC(ifNull(ref, ''))) AS refHost,
    arrayFirst(source -> refHost = source.1 OR endsWith(refHost, concat('.', source.1)), [
      ('chatgpt.com', 'OpenAI'), ('chat.openai.com', 'OpenAI'), ('claude.ai', 'Anthropic'),
      ('perplexity.ai', 'Perplexity'), ('gemini.google.com', 'Google'), ('copilot.microsoft.com', 'Microsoft')
    ]).2 AS assistantProvider,
    coalesce(sid, psid) AS sessionId
`

export interface BotReferral {
  provider: string
  sessions: number
}

export function buildBotQueries(filters: V2Filter[] = []) {
  const params: Record<string, string> = {}
  const match = (dimension: string, column: string) => {
    const clauses = filters.flatMap((filter, index) => {
      if (filter.dimension !== dimension) return []

      const { operator, value } = filter
      const exclude = operator === 'is_not' || operator === 'contains_not'
      const contains = operator === 'contains' || operator === 'contains_not'
      const values = Array.isArray(value) ? value : [value]
      return values.map((item, offset) => {
        if (item === null || item.toLowerCase() === 'null') {
          return `${column} ${exclude ? '!=' : '='} ''`
        }
        const param = `botFilter_${index}_${offset}`
        params[param] = item
        const comparison = contains
          ? `${column} ILIKE concat('%', {${param}:String}, '%')`
          : `${column} = {${param}:String}`
        return exclude ? `NOT (${comparison})` : comparison
      })
    })
    return clauses.length ? `AND (${clauses.join(' OR ')})` : ''
  }

  const matchesPageAndCountry = `
    ({page:String} = '' OR pagePath = {page:String})
    AND ({country:String} = '' OR ${countryCode} = {country:String})
    ${match('page', 'pagePath')}
    ${match('country', countryCode)}
  `

  const matchesBot = `
    ({scope:String} != 'ai' OR startsWith(botPurpose, 'ai_'))
    AND ({purpose:String} = '' OR botPurpose = {purpose:String})
    AND ({provider:String} = '' OR botProvider = {provider:String})
    ${match('purpose', 'botPurpose')}
    ${match('provider', 'botProvider')}
  `

  const referredPageview = `
    type = 'pageview' AND botReason = '' AND sessionId != 0 AND ref IS NOT NULL
    AND assistantProvider != '' AND ({provider:String} = '' OR assistantProvider = {provider:String})
    ${match('provider', 'assistantProvider')}
  `

  const firstBotObservationQuery = `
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

  const aiReferralsQuery = `
    WITH ${pagePathColumns}, ${referralColumns}
    SELECT assistantProvider AS provider, uniqExact(sessionId) AS sessions
    FROM events
    WHERE pid = {pid:FixedString(12)} AND ${referredPageview} AND ${matchesPageAndCountry}
      AND created BETWEEN toDateTime({from:String}, 'UTC') AND toDateTime({to:String}, 'UTC')
    GROUP BY assistantProvider
    ORDER BY sessions DESC, provider
  `

  const observations = `
    WITH observations AS (
      SELECT created, botName, botProvider, botPurpose, pg, cc, reason, 1 AS wasBlocked
      FROM bot_blocks WHERE ${conditions}
      UNION ALL
      SELECT created, botName, botProvider, botPurpose, pg, cc, '' AS reason, 0 AS wasBlocked
      FROM events WHERE ${conditions} AND {scope:String} != 'blocked' AND ${allowedBotEvents}
    ),
    ${pagePathColumns}
  `

  const botSummaryQuery = `
    ${observations}
    SELECT ${counts}, ${aiCount}
    FROM observations
    WHERE ${matchesPageAndCountry}
  `

  const botTimeseriesQuery = `
    ${observations}
    SELECT ${bucket} AS name, ${counts}, ${aiPurposeCounts}
    FROM observations
    WHERE ${matchesPageAndCountry}
    GROUP BY name
  `

  const botBreakdownQuery = (dimension: BotDimension) => `
    ${observations}
    SELECT ${breakdownColumns[dimension]} AS name, ${counts}
    FROM observations
    WHERE ${matchesPageAndCountry}
    GROUP BY name WITH TOTALS
    HAVING name != ''
    ORDER BY requests DESC, name
    LIMIT 20
    SETTINGS totals_mode = 'before_having'
  `

  const botReportQuery = `
    ${observations}
    SELECT dimension.1 AS kind, dimension.2 AS name, ${counts}, ${aiCount}, ${aiPurposeCounts}
    FROM observations
    ARRAY JOIN [
      ('summary', 'total'),
      ('chart', ${bucket}),
      ${botDimensions.map((key) => `('${key}', ${breakdownColumns[key]})`).join(', ')}
    ] AS dimension
    WHERE dimension.2 != '' AND ${matchesPageAndCountry}
    GROUP BY kind, name
    QUALIFY kind = 'chart' OR row_number() OVER (PARTITION BY kind ORDER BY requests DESC, name) <= 20
    ORDER BY kind, requests DESC, name
  `

  return {
    params,
    firstBotObservationQuery,
    aiReferralsQuery,
    botSummaryQuery,
    botTimeseriesQuery,
    botBreakdownQuery,
    botReportQuery,
  }
}

export interface BotSummaryRow {
  requests: number
  blocked: number
  ai: number
}

export interface BotBreakdownRow {
  name: string
  requests: number
  blocked: number
}

export interface BotChartRow extends BotBreakdownRow {
  aiAnswer: number
  aiSearch: number
  aiTraining: number
  aiOther: number
}

export interface BotReportRow extends BotSummaryRow, BotChartRow {
  kind: BotDimension | 'chart' | 'summary'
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

export function formatBotSummary(row?: BotSummaryRow) {
  const total = Number(row?.requests ?? 0)
  const blocked = Number(row?.blocked ?? 0)
  return { total, ai: Number(row?.ai ?? 0), blocked, allowed: total - blocked }
}

export function formatBotBreakdownRow(row: BotBreakdownRow) {
  return {
    name: row.name,
    count: Number(row.requests),
    blocked: Number(row.blocked),
  }
}

export function formatBotChart(rows: BotChartRow[], x: string[]) {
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

  for (const row of rows) {
    const index = positions.get(row.name)
    if (index === undefined) continue
    chart.allowed[index] = Number(row.requests) - Number(row.blocked)
    chart.blocked[index] = Number(row.blocked)
    chart.aiAnswer[index] = Number(row.aiAnswer)
    chart.aiSearch[index] = Number(row.aiSearch)
    chart.aiTraining[index] = Number(row.aiTraining)
    chart.aiOther[index] = Number(row.aiOther)
  }

  return chart
}

export function formatBotReport(
  rows: BotReportRow[],
  x: string[],
  timeBucket: TimeBucketType,
) {
  const summary = formatBotSummary(rows.find((row) => row.kind === 'summary'))
  const chart = formatBotChart(
    rows.filter((row) => row.kind === 'chart'),
    x,
  )
  const rankings: Record<
    BotDimension,
    ReturnType<typeof formatBotBreakdownRow>[]
  > = {
    providers: [],
    purposes: [],
    bots: [],
    countries: [],
    pages: [],
    reasons: [],
  }

  for (const row of rows) {
    if (row.kind !== 'summary' && row.kind !== 'chart') {
      rankings[row.kind].push(formatBotBreakdownRow(row))
    }
  }

  return { summary, chart, ...rankings, timeBucket }
}
