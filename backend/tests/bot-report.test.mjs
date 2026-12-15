import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc.js'
import timezone from 'dayjs/plugin/timezone.js'

dayjs.extend(utc)
dayjs.extend(timezone)

const available = spawnSync('clickhouse-local', ['--version']).status === 0
const pid = 'aaaaaaaaaaaa'
const start = '2026-12-07 00:00:00'
const end = '2026-12-08 23:59:59'

const fixture = `
  CREATE TABLE bot_blocks (pid FixedString(12), created DateTime('UTC'),
    reason LowCardinality(String), cc Nullable(FixedString(2)), pg Nullable(String),
    botName LowCardinality(String), botProvider LowCardinality(String), botPurpose LowCardinality(String)) ENGINE=Memory;
  CREATE TABLE events (pid FixedString(12), created DateTime('UTC'),
    type LowCardinality(String), cc Nullable(FixedString(2)), pg Nullable(String),
    botName LowCardinality(String), botProvider LowCardinality(String), botPurpose LowCardinality(String),
    botReason LowCardinality(String), ref Nullable(String), sid Nullable(UInt64), psid Nullable(UInt64)) ENGINE=Memory;
  INSERT INTO bot_blocks (pid, created, reason, cc) VALUES
    ('aaaaaaaaaaaa', '2026-12-07 08:00:00', 'headless_browser', 'GB');
  INSERT INTO bot_blocks VALUES
    ('aaaaaaaaaaaa', '2026-12-08 12:00:00', 'user_agent', 'US', 'https://example.org/docs?q=x#section', 'GPTBot', 'OpenAI', 'ai_training'),
    ('bbbbbbbbbbbb', '2026-12-07 01:00:00', 'user_agent', 'US', '/docs', 'GPTBot', 'OpenAI', 'ai_training'),
    ('bbbbbbbbbbbb', '2026-12-07 01:00:00', 'user_agent', 'US', '/a/../docs', 'GPTBot', 'OpenAI', 'ai_training'),
    ('bbbbbbbbbbbb', '2026-12-08 12:00:00', 'user_agent', 'US', 'https://example.org?q=x', 'GPTBot', 'OpenAI', 'ai_training'),
    ('bbbbbbbbbbbb', '2026-12-08 12:00:00', 'user_agent', 'US', concat('/', repeat('é', 2048)), 'GPTBot', 'OpenAI', 'ai_training');
  INSERT INTO events (pid, created, type, cc, pg, botName, botProvider, botPurpose, botReason, ref, sid) VALUES
    ('bbbbbbbbbbbb', '2026-12-08 03:00:00', 'pageview', 'US', 'https://example.org/a/../docs?campaign=private', 'GPTBot', 'OpenAI', 'ai_training', 'user_agent', NULL, NULL),
    ('aaaaaaaaaaaa', '2026-12-08 03:00:00', 'pageview', 'US', 'docs?private=1#start', 'GPTBot', 'OpenAI', 'ai_training', 'user_agent', 'https://claude.ai', 25),
    ('aaaaaaaaaaaa', '2026-12-08 03:00:00', 'performance', 'US', '/docs', 'GPTBot', 'OpenAI', 'ai_training', 'user_agent', 'https://claude.ai', 25),
    ('aaaaaaaaaaaa', '2026-12-08 14:00:00', 'custom_event', NULL, 'products/widgets#private?q=x', 'Googlebot', 'Google', 'search_index', 'user_agent', NULL, NULL),
    ('aaaaaaaaaaaa', '2026-12-08 13:00:00', 'pageview', NULL, '/', '', '', '', '', NULL, NULL),
    ('aaaaaaaaaaaa', '2025-01-01 01:00:00', 'pageview', NULL, '/', '', '', '', '', NULL, NULL);
  INSERT INTO events (pid, created, type, sid, psid, ref, pg, cc) VALUES
    ('aaaaaaaaaaaa', '2026-12-07 01:00:00', 'pageview', 10, 5, 'https://chatgpt.com', 'docs?src=chat', 'CA'),
    ('aaaaaaaaaaaa', '2026-12-07 01:03:00', 'pageview', 10, 5, 'https://chat.openai.com', 'https://example.org/docs#start', 'CA'),
    ('aaaaaaaaaaaa', '2026-12-07 01:04:00', 'pageview', 10, 5, NULL, '/docs', 'GB'),
    ('aaaaaaaaaaaa', '2026-12-07 01:03:00', 'pageview', 11, 5, 'https://preview.CHATGPT.COM', '/docs/api', 'GB'),
    ('aaaaaaaaaaaa', '2026-12-07 01:00:00', 'pageview', NULL, 12, 'https://www.perplexity.ai/', '/docs', NULL),
    ('bbbbbbbbbbbb', '2026-12-06 01:00:00', 'pageview', 30, 5, 'https://chatgpt.com', '/docs', 'CA');
  INSERT INTO events (pid, created, type, sid, psid, ref, botReason) VALUES
    ('aaaaaaaaaaaa', '2026-12-07 01:00:00', 'pageview', 20, 5, NULL, ''),
    ('aaaaaaaaaaaa', '2026-12-07 01:00:00', 'pageview', 21, 5, 'https://claude.ai.unrelated.net', ''),
    ('aaaaaaaaaaaa', '2026-12-07 01:00:00', 'pageview', 21, 5, 'https://unrelated-claude.ai', ''),
    ('aaaaaaaaaaaa', '2026-12-07 01:00:00', 'pageview', NULL, 0, 'https://gemini.google.com/', ''),
    ('bbbbbbbbbbbb', '2026-12-07 01:00:00', 'pageview', 24, 5, 'https://claude.ai', ''),
    ('aaaaaaaaaaaa', '2026-12-01 01:00:00', 'pageview', 23, 5, 'https://claude.ai', '');
`

function queryResponse(sql, overrides = {}) {
  const params = {
    pid,
    from: start,
    to: end,
    scope: 'all',
    includeReferrals: 0,
    provider: '',
    purpose: '',
    page: '',
    country: '',
    timezone: 'America/New_York',
    bucketFormat: '%F',
    ...overrides,
  }
  const result = spawnSync(
    'clickhouse-local',
    [
      '--multiquery',
      ...Object.entries(params).map(
        ([key, value]) => `--param_${key}=${value}`,
      ),
    ],
    {
      input: `${fixture}\n${sql}\nFORMAT JSON;`,
      encoding: 'utf8',
      timeout: 15000,
    },
  )
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

function query(sql, overrides) {
  return queryResponse(sql, overrides).data
}

for (const edition of ['cloud', 'community']) {
  const {
    botDimensions,
    buildBotQueries,
    formatBotBreakdownRow,
    formatBotChart,
    formatBotSummary,
    formatBotReport,
    getBotSubdayAxis,
  } = await import(`../apps/${edition}/src/analytics/bot-report.ts`)
  const {
    aiReferralsQuery,
    botReportQuery,
    botSummaryQuery,
    botTimeseriesQuery,
    botBreakdownQuery,
    firstBotObservationQuery,
  } = buildBotQueries()

  test(`${edition} skips missing local hours and groups repeated local hours`, () => {
    const axis = (from, to) =>
      getBotSubdayAxis(
        dayjs.utc(from),
        dayjs.utc(to),
        'hour',
        'America/New_York',
      )
    assert.deepEqual(axis('2026-03-08T05:00:00Z', '2026-03-08T08:00:00Z'), [
      '2026-03-08 00:00:00',
      '2026-03-08 01:00:00',
      '2026-03-08 03:00:00',
      '2026-03-08 04:00:00',
    ])
    assert.deepEqual(axis('2026-11-01T04:00:00Z', '2026-11-01T07:00:00Z'), [
      '2026-11-01 00:00:00',
      '2026-11-01 01:00:00',
      '2026-11-01 02:00:00',
    ])
  })

  test(
    `${edition} independent bot queries match the report including unclassified requests`,
    { skip: !available },
    () => {
      const x = ['2026-12-06', '2026-12-07', '2026-12-08']
      const report = formatBotReport(query(botReportQuery), x, 'day')
      assert.deepEqual(
        formatBotSummary(query(botSummaryQuery)[0]),
        report.summary,
      )
      assert.deepEqual(
        formatBotChart(query(botTimeseriesQuery), x),
        report.chart,
      )
      for (const dimension of botDimensions) {
        const { data, totals } = queryResponse(botBreakdownQuery(dimension))
        assert.deepEqual(data.map(formatBotBreakdownRow), report[dimension])
        assert.equal(Number(totals.requests), report.summary.total, dimension)
      }
      const filters = {
        page: '/docs',
        country: 'US',
        scope: 'blocked',
        provider: 'OpenAI',
      }
      const filtered = formatBotReport(query(botReportQuery, filters), x, 'day')
      assert.deepEqual(
        formatBotSummary(query(botSummaryQuery, filters)[0]),
        filtered.summary,
      )
      assert.deepEqual(
        formatBotChart(query(botTimeseriesQuery, filters), x),
        filtered.chart,
      )
      const { data, totals } = queryResponse(
        botBreakdownQuery('pages'),
        filters,
      )
      assert.deepEqual(data.map(formatBotBreakdownRow), filtered.pages)
      assert.equal(Number(totals.requests), filtered.summary.total)
    },
  )

  test(
    `${edition} applies dashboard filter operators to bot activity and AI referrals`,
    { skip: !available },
    () => {
      const pages = buildBotQueries([
        { dimension: 'page', operator: 'is', value: '/docs' },
        { dimension: 'page', operator: 'is', value: '/products/widgets' },
      ])
      assert.deepEqual(
        formatBotSummary(query(pages.botSummaryQuery, pages.params)[0]),
        { total: 3, allowed: 2, blocked: 1, ai: 2 },
      )

      const bots = buildBotQueries([
        { dimension: 'purpose', operator: 'contains_not', value: 'TRAIN' },
        { dimension: 'country', operator: 'is_not', value: 'GB' },
      ])
      assert.deepEqual(
        query(bots.botTimeseriesQuery, bots.params).map(formatBotBreakdownRow),
        [{ name: '2026-12-08', count: 1, blocked: 0 }],
      )
      assert.deepEqual(
        query(bots.botBreakdownQuery('providers'), bots.params).map(
          formatBotBreakdownRow,
        ),
        [{ name: 'Google', count: 1, blocked: 0 }],
      )
      assert.equal(
        query(bots.firstBotObservationQuery, bots.params)[0].firstCreated,
        '2026-12-08 14:00:00',
      )

      const ai = buildBotQueries([
        { dimension: 'provider', operator: 'contains', value: 'open' },
        { dimension: 'page', operator: 'is', value: '/docs' },
      ])
      const params = { ...ai.params, scope: 'ai', includeReferrals: 1 }
      const referrals = query(ai.aiReferralsQuery, params)
      assert.deepEqual(
        referrals.map(({ provider, sessions }) => [provider, Number(sessions)]),
        [['OpenAI', 1]],
      )
      assert.equal(
        query(ai.firstBotObservationQuery, params)[0].firstCreated,
        '2026-12-07 01:00:00',
      )
    },
  )

  test(
    `${edition} attributes distinct referred sessions to recognized AI hosts`,
    { skip: !available },
    () => {
      const rows = (params) =>
        query(aiReferralsQuery, params).map(({ provider, sessions }) => ({
          provider,
          sessions: Number(sessions),
        }))
      assert.deepEqual(rows(), [
        { provider: 'OpenAI', sessions: 2 },
        { provider: 'Perplexity', sessions: 1 },
      ])
      assert.equal(
        query(firstBotObservationQuery, { includeReferrals: 1 })[0]
          .firstCreated,
        '2026-12-01 01:00:00',
      )
      assert.deepEqual(rows({ provider: 'Perplexity' }), [
        { provider: 'Perplexity', sessions: 1 },
      ])
      assert.deepEqual(rows({ page: '/docs' }), [
        { provider: 'OpenAI', sessions: 1 },
        { provider: 'Perplexity', sessions: 1 },
      ])
      assert.deepEqual(rows({ page: '/docs/api', provider: 'Perplexity' }), [])
      assert.deepEqual(rows({ page: '/docs', country: 'CA' }), [
        { provider: 'OpenAI', sessions: 1 },
      ])
      assert.deepEqual(rows({ page: '/docs', country: 'GB' }), [])
      assert.equal(
        query(firstBotObservationQuery, {
          includeReferrals: 1,
          page: '/docs',
        })[0].firstCreated,
        '2026-12-07 01:00:00',
      )
      assert.equal(
        query(firstBotObservationQuery, {
          country: 'CA',
          includeReferrals: 1,
        })[0].firstCreated,
        '2026-12-07 01:00:00',
      )
    },
  )

  test(
    `${edition} filters the bot report by observation country`,
    { skip: !available },
    () => {
      const report = (params) =>
        formatBotReport(
          query(botReportQuery, params),
          ['2026-12-07', '2026-12-08'],
          'day',
        )
      const filters = {
        page: '/docs',
        provider: 'OpenAI',
        purpose: 'ai_training',
        scope: 'ai',
      }
      const us = report({ country: 'US', ...filters })
      assert.deepEqual(us.summary, { total: 2, allowed: 1, blocked: 1, ai: 2 })
      assert.deepEqual(us.countries, [{ name: 'US', count: 2, blocked: 1 }])
      assert.deepEqual(us.chart.allowed, [1, 0])
      assert.deepEqual(us.chart.blocked, [0, 1])
      assert.equal(report({ country: 'GB', ...filters }).summary.total, 0)

      const legacy = report({ country: 'GB', scope: 'blocked' })
      assert.deepEqual(legacy.summary, {
        total: 1,
        allowed: 0,
        blocked: 1,
        ai: 0,
      })
      assert.deepEqual(legacy.reasons, [
        { name: 'headless_browser', count: 1, blocked: 1 },
      ])
      assert.deepEqual(legacy.pages, [])
      assert.equal(report({ country: 'CA' }).summary.total, 0)
      assert.equal(
        query(firstBotObservationQuery, { country: 'CA' })[0].firstCreated,
        null,
      )
      assert.equal(
        query(firstBotObservationQuery, { country: 'US' })[0].firstCreated,
        '2026-12-08 03:00:00',
      )
      assert.equal(
        query(firstBotObservationQuery, {
          ...filters,
          country: 'US',
          scope: 'blocked',
        })[0].firstCreated,
        '2026-12-08 12:00:00',
      )
      assert.equal(
        query(firstBotObservationQuery, { ...filters, country: 'GB' })[0]
          .firstCreated,
        null,
      )
    },
  )

  test(
    `${edition} filters requests by the page path displayed in the breakdown`,
    { skip: !available },
    () => {
      const report = (params) =>
        formatBotReport(
          query(botReportQuery, params),
          ['2026-12-07', '2026-12-08'],
          'day',
        )
      const docs = report({ page: '/docs' })
      assert.deepEqual(docs.summary, {
        total: 2,
        ai: 2,
        allowed: 1,
        blocked: 1,
      })
      assert.deepEqual(docs.chart.allowed, [1, 0])
      assert.deepEqual(docs.chart.blocked, [0, 1])
      assert.deepEqual(docs.pages, [{ name: '/docs', count: 2, blocked: 1 }])
      assert.deepEqual(docs.providers, [
        { name: 'OpenAI', count: 2, blocked: 1 },
      ])
      assert.deepEqual(docs.reasons, [
        { name: 'user_agent', count: 1, blocked: 1 },
      ])
      assert.equal(report({ page: '/docs', scope: 'blocked' }).summary.total, 1)
      assert.equal(
        report({ page: '/docs', provider: 'Google' }).summary.total,
        0,
      )
      assert.equal(
        report({ page: '/docs', purpose: 'search_index' }).summary.total,
        0,
      )
      assert.equal(report({ page: '/products' }).summary.total, 0)
      assert.equal(report({ page: '/' }).summary.total, 0)
      assert.equal(
        query(firstBotObservationQuery, { page: '/docs' })[0].firstCreated,
        '2026-12-08 03:00:00',
      )

      const otherProject = { pid: 'bbbbbbbbbbbb' }
      assert.deepEqual(report({ ...otherProject, page: '/a/../docs' }).pages, [
        { name: '/a/../docs', count: 2, blocked: 1 },
      ])
      for (const page of ['/', '/' + 'é'.repeat(2047)]) {
        assert.deepEqual(report({ ...otherProject, page }).pages, [
          { name: page, count: 1, blocked: 1 },
        ])
      }
    },
  )

  test(
    `${edition} counts legacy blocks, AI, and accepted bot events once`,
    { skip: !available },
    () => {
      const x = ['2026-12-06', '2026-12-07', '2026-12-08']
      const report = formatBotReport(query(botReportQuery), x, 'day')
      assert.deepEqual(report.summary, {
        total: 4,
        ai: 2,
        blocked: 2,
        allowed: 2,
      })
      assert.deepEqual(report.chart, {
        x,
        allowed: [0, 1, 1],
        blocked: [0, 1, 1],
        aiAnswer: [0, 0, 0],
        aiSearch: [0, 0, 0],
        aiTraining: [0, 1, 1],
        aiOther: [0, 0, 0],
      })
      assert.deepEqual(report.pages[0], { name: '/docs', count: 2, blocked: 1 })
      assert.equal(report.pages[1].name, '/products/widgets')
      assert.deepEqual(report.providers[0], {
        name: 'OpenAI',
        count: 2,
        blocked: 1,
      })
      assert.deepEqual(report.countries[0], {
        name: 'US',
        count: 2,
        blocked: 1,
      })
      assert.deepEqual(
        report.reasons.map((row) => row.name),
        ['headless_browser', 'user_agent'],
      )
      assert.equal(
        query(firstBotObservationQuery)[0].firstCreated,
        '2026-12-07 08:00:00',
      )
    },
  )

  test(
    `${edition} applies scope, purpose, provider and date filters to the whole report`,
    { skip: !available },
    () => {
      const report = (params) =>
        formatBotReport(
          query(botReportQuery, params),
          ['2026-12-07', '2026-12-08'],
          'day',
        )
      assert.deepEqual(report({ scope: 'ai' }).summary, {
        total: 2,
        ai: 2,
        blocked: 1,
        allowed: 1,
      })
      assert.deepEqual(report({ scope: 'blocked' }).summary, {
        total: 2,
        ai: 1,
        blocked: 2,
        allowed: 0,
      })
      assert.deepEqual(
        report({ purpose: 'search_index', provider: 'Google' }).bots,
        [{ name: 'Googlebot', count: 1, blocked: 0 }],
      )
      const empty = report({ purpose: 'search_index', provider: 'OpenAI' })
      assert.equal(empty.summary.total, 0)
      assert.deepEqual(empty.pages, [])
      assert.deepEqual(empty.chart.allowed, [0, 0])
      assert.equal(report({ to: '2026-12-08 02:59:59' }).summary.total, 1)
    },
  )
}
