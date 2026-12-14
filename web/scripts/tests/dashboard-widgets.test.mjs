import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileTestModule } from './compile-test-module.mjs'

const load = (file, imports = {}) =>
  compileTestModule(new URL('../../app/' + file, import.meta.url))({
    crypto,
    require: (name) => {
      assert.ok(Object.hasOwn(imports, name), 'Unexpected import ' + name)
      return imports[name]
    },
  })
const folder = 'pages/Project/tabs/Dashboards/'
const types = load(folder + 'types.ts')
const widgets = load(folder + 'widgets.ts', {
  './types': types,
  '~/utils/randomUUID': load('utils/randomUUID.ts'),
  '~/lib/v2Dimensions': load('lib/v2Dimensions.ts'),
})
const reports = (endpoints = {}) =>
  load(folder + 'reports.ts', {
    './widgets': widgets,
    '~/api/v2/endpoints': endpoints,
  })
const card = widgets.newWidget()
const common = {
  from: '2026-01-01',
  to: '2026-01-31',
  timezone: 'Europe/London',
  filters: [{ dimension: 'country', value: 'GB', operator: 'is' }],
}
const signal = AbortSignal.timeout(5000)

test('each template has valid, independent, non-overlapping widgets', () => {
  const ids = new Set()
  for (const template of widgets.templates) {
    const items = widgets.templateWidgets(template, {}, (key) => key)
    assert.equal(items.length === 0, template === 'blank')
    assert.ok(items.length <= types.maxWidgets)
    for (const [index, item] of items.entries()) {
      assert.ok(!ids.has(item.id))
      ids.add(item.id)
      assert.ok(item.title && widgets.hasRequiredData(item))
      assert.ok(widgets.chartChoices(item.metric).includes(item.chart))
      assert.ok(
        item.x >= 0 &&
          item.w >= 3 &&
          item.w + item.x <= 12 &&
          item.h >= 2 &&
          item.h <= 10,
      )
      for (const other of items.slice(index + 1)) {
        assert.ok(
          item.x + item.w <= other.x ||
            other.x + other.w <= item.x ||
            item.y + item.h <= other.y ||
            other.y + other.h <= item.y,
        )
      }
    }
  }
})

test('metric changes retain compatible filters and discard irrelevant chart settings', () => {
  const grouped = widgets.configureWidget({
    ...card,
    chart: 'donut',
    dimension: 'referrer',
    filters: [
      ...common.filters,
      { dimension: 'os', operator: 'is', value: 'Mac' },
    ],
  })
  const perf = widgets.configureWidget({ ...grouped, metric: 'ttfb' })
  assert.equal(perf.chart, 'line')
  assert.equal(perf.dimension, undefined)
  assert.equal(perf.limit, undefined)
  assert.equal(perf.measure, 'median')
  assert.deepEqual([...perf.filters], common.filters)
  const custom = widgets.configureWidget({ ...grouped, metric: 'event_sum' })
  assert.equal(custom.chart, 'stat')
  assert.ok(!widgets.hasRequiredData({ ...custom, event: 'order' }))
  assert.ok(
    widgets.hasRequiredData({ ...custom, event: 'order', property: 'total' }),
  )
  assert.ok(!widgets.groupsFor('pageviews', 'table').includes('entry_page'))
  assert.ok(widgets.groupsFor('visitors', 'table').includes('entry_page'))
  assert.ok(!widgets.supportsTrend('users'))
  assert.ok(!widgets.supportsTrend('load_time'))
  assert.equal(
    widgets.configureWidget({
      ...grouped,
      metric: 'sessions',
      dimension: 'entry_page',
    }).dimension,
    'country',
  )
})

test('widget filters override the same dashboard field and skip unsupported dimensions', () => {
  const { widgetFilters } = reports()
  const local = { dimension: 'country', operator: 'is', value: 'FR' }
  const page = { dimension: 'page', operator: 'is', value: '/pricing' }
  const result = widgetFilters({ ...card, metric: 'ttfb', filters: [local] }, [
    ...common.filters,
    page,
    { dimension: 'referrer', value: 'news' },
    { dimension: 'event', value: 'purchase' },
  ])
  assert.deepEqual([...result], [page, local])
})

test('summary requests share common parameters and isolate the requested event', async () => {
  const { summaryQuery } = reports({ getSummary: (...args) => args })
  const [pid, source, params, requestSignal] = await summaryQuery(
    'project',
    common,
    'add, to cart',
  ).queryFn({ signal })
  assert.equal(pid, 'project')
  assert.equal(source, 'traffic')
  assert.equal(requestSignal, signal)
  assert.equal(params.filters.at(-1).dimension, 'event')
  assert.equal(params.filters.at(-1).value, 'add, to cart')
  assert.equal(common.filters.length, 1)
  assert.deepEqual({ ...params, filters: common.filters }, common)
})

test('ratios compare period totals and distinguish a zero numerator from an undefined ratio', () => {
  const { summaryReport } = reports()
  const item = {
    metric: 'ratio',
    numerator: 'event_count',
    denominator: 'visitors',
    percent: true,
  }
  const top = { current: { pageviews: 3 }, previous: { pageviews: 1 } }
  const bottom = { current: { visitors: 12 }, previous: { visitors: 5 } }
  const report = summaryReport(item, top, bottom)
  assert.equal(report.points[0].value, 25)
  assert.equal(report.previous, 20)
  top.current.pageviews = 0
  assert.equal(summaryReport(item, top, bottom).points[0].value, 0)
  bottom.current.visitors = 0
  assert.equal(summaryReport(item, top, bottom).points.length, 0)
})

test('event property widgets request numeric aggregates and use the chosen operation', async () => {
  const { reportQuery } = reports({
    getCustomMetrics: (pid, params) => {
      assert.equal(params.timezone, common.timezone)
      assert.deepEqual(JSON.parse(params.metrics), [
        {
          customEventName: 'checkout',
          metricKey: 'price',
          metaValueType: 'float',
        },
      ])
      return {
        data: [
          { current: { sum: 30, avg: 15 }, previous: { sum: 25, avg: 5 } },
        ],
      }
    },
  })
  for (const [metric, value, previous] of [
    ['event_sum', 30, 25],
    ['event_avg', 15, 5],
  ]) {
    const report = await reportQuery('p', common, 'day', {
      metric,
      event: 'checkout',
      property: 'price',
    }).queryFn({ signal })
    assert.equal(report.points[0].value, value)
    assert.equal(report.previous, previous)
  }
})

test('trends and breakdowns use the selected data source, bucket, dimension and row limit', async () => {
  const { reportQuery } = reports({
    getTimeseries: (pid, source, params) => {
      assert.equal(source, 'errors')
      assert.equal(params.timeBucket, 'hour')
      assert.equal(params.metrics[0], 'occurrences')
      return {
        data: [{ timestamp: '2026-01-01T01:00:00Z', occurrences: 7 }],
        meta: { timeBucket: 'hour' },
      }
    },
    getBreakdown: (pid, source, params) => {
      assert.equal(source, 'performance')
      assert.equal(params.dimension, 'page')
      assert.equal(params.measure, 'p95')
      assert.equal(params.limit, 15)
      return { data: [{ value: '/checkout', ttfb: 0.4 }] }
    },
    getCustomEvents: () => ({ data: [{ event: 'order', count: 4 }] }),
  })
  const run = (widget) =>
    reportQuery('p', common, 'hour', widget).queryFn({ signal })
  assert.equal((await run({ metric: 'occurrences' })).points[0].value, 7)
  const perf = await run({
    metric: 'ttfb',
    dimension: 'page',
    measure: 'p95',
    limit: 15,
  })
  assert.equal(perf.points[0].label, '/checkout')
  assert.equal(perf.points[0].value, 0.4)
  const events = await run({ metric: 'event_count', dimension: 'event' })
  assert.equal(events.points[0].label, 'order')
  assert.equal(events.points[0].value, 4)
})
