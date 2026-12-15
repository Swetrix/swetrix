import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { compileFunction } from 'node:vm'
import { transformSync } from 'esbuild'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const require = createRequire(import.meta.url)
const { QueryClient, QueryClientProvider } = require('@tanstack/react-query')
const app = fileURLToPath(new URL('../../app', import.meta.url))
const modules = new Map()
const empty = () => null
const context = {
  filters: [],
  period: '7d',
  periodPairs: [{ period: '7d', tbs: ['day'] }],
  timeBucket: 'day',
  timezone: 'UTC',
  size: { width: 1000 },
}
const project = {
  isDataExists: true,
  isCaptchaDataExists: true,
  isErrorDataExists: true,
  funnels: [
    { id: 'pricing', name: 'Pricing visits', steps: ['/', '/pricing'] },
  ],
}
const overrides = {
  'billboard.js': new Proxy({}, { get: () => empty }),
  'utils/analytics': { trackError: empty },
  '@phosphor-icons/react': new Proxy({}, { get: () => empty }),
  'react-i18next': {
    useTranslation: () => ({ t: (key) => key, i18n: { language: 'en' } }),
    Trans: empty,
  },
  'react-router': {
    useSearchParams: () => [context.params, empty],
    useNavigate: () => empty,
    useFetcher: () => ({ state: 'idle' }),
  },
  'providers/CurrentProjectProvider': {
    useCurrentProject: () => ({ id: 'demo', project }),
    useProjectPassword: () => null,
  },
  'providers/AuthProvider': { useAuth: () => ({ isAuthenticated: true }) },
  'modals/NewFunnel': empty,
  'providers/ThemeProvider': { useTheme: () => ({ theme: 'light' }) },
  'hooks/useAnnotations': {
    useAnnotations: () => ({ annotations: [], contextMenu: {} }),
  },
  'pages/Project/View/ViewProject': { useViewProjectContext: () => context },
  'pages/Project/View/components/MainChart': {
    MainChart: ({ chartId }) => chartId,
  },
  'pages/Project/View/components/DashboardHeader': () => 'dashboard-header',
  'pages/Project/View/components/ProjectViewHeaderActions': empty,
  'pages/Project/View/components/ChartContextMenu': { ChartContextMenu: empty },
  'pages/Project/View/components/ChartTypeSwitcher': {
    ChartTypeSwitcher: empty,
  },
  'pages/Project/tabs/Traffic/SessionsDrawer': { SessionsDrawer: empty },
  'modals/AnnotationModal': empty,
  'ui/Modal': empty,
  'ui/Tooltip': empty,
  'ui/Dropdown': empty,
  'ui/Link': {
    Link: ({ children, to, 'aria-label': label }) => {
      if (label) context.links.push({ label, to })
      return children
    },
  },
  'ui/BillboardChart': empty,
}

function load(id, base = app) {
  if (overrides[id]) return overrides[id]
  if (!id.startsWith('.') && !id.startsWith('~/')) return require(id)
  const path = id.startsWith('~/') ? join(app, id.slice(2)) : join(base, id)
  if (path.endsWith('.json')) return require(path)
  const override = overrides[path.slice(app.length + 1)]
  if (override) return override
  if (modules.has(path)) return modules.get(path).exports
  const file = ['.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((ext) => path + ext)
    .find(existsSync)
  assert.ok(file, path)
  const { code } = transformSync(readFileSync(file, 'utf8'), {
    loader: file.endsWith('.tsx') ? 'tsx' : 'ts',
    format: 'cjs',
    jsx: 'automatic',
    target: 'es2022',
  })
  const module = { exports: {} }
  modules.set(path, module)
  const run = compileFunction(code, ['module', 'exports', 'require'], {
    filename: file,
  })
  run(module, module.exports, (dep) => load(dep, dirname(file)))
  return module.exports
}

function dashboard(name, search = '') {
  context.activeTab = name.toLowerCase()
  context.params = new URLSearchParams(search)
  context.params.set('tab', context.activeTab)
  const { parseFiltersFromUrl, toggleFilterInUrl } = load(
    '~/utils/analyticsUrl',
  )
  context.filters = parseFiltersFromUrl(context.params)
  context.getFilterLink = (dimension, value) => ({
    search: toggleFilterInUrl(context.params, dimension, value).toString(),
  })
  context.links = []
  const Tab = load(`~/pages/Project/tabs/${name}/${name}View`).default
  const client = new QueryClient({
    defaultOptions: { queries: { retryOnMount: false, staleTime: 60_000 } },
  })
  const render = () =>
    renderToStaticMarkup(
      h(
        QueryClientProvider,
        { client },
        h(Tab, { projectId: 'demo', tnMapping: {}, customMetrics: [] }),
      ),
    )
  const queries = () => client.getQueryCache().getAll()
  const query = (part) =>
    queries().find(
      ({ queryKey }) => queryKey[3] === part && queryKey[4] !== null,
    )
  const set = (part, data) =>
    client.setQueryData(query(part).queryKey, { data, meta: { pid: 'demo' } })
  return { render, queries, query, set, client }
}

for (const [name, labels] of [
  [
    'Traffic',
    [
      'dashboard.users',
      'project.location',
      'project.pages',
      'project.devices',
      'project.metadata',
      'dashboard.events',
    ],
  ],
  [
    'Performance',
    [
      'dashboard.frontend',
      'dashboard.network',
      'project.location',
      'project.devices',
      'project.pages',
    ],
  ],
  [
    'Bots',
    [
      'project.bots.metrics.total',
      'project.bots.panels.providers',
      'project.bots.panels.pages',
      'project.bots.panels.countries',
    ],
  ],
  [
    'Captcha',
    [
      'project.captchaAnalytics.generated',
      'project.captchaAnalytics.passed',
      'project.panelTabs.country',
      'project.panelTabs.solve_time',
    ],
  ],
  [
    'SEO',
    [
      'project.seo.clicks',
      'project.seo.brandedTraffic',
      'project.seo.impressionsByPosition',
      'project.seo.topPages',
      'project.seo.topQueries',
    ],
  ],
  ['Journeys', ['dashboard.journeys', 'project.journeys.stepsSliderLabel']],
  ['Profiles', ['dashboard.profiles']],
  ['Sessions', ['dashboard.sessions']],
  [
    'Errors',
    ['project.totalErrors', 'project.affectedUsers', 'project.recentErrors'],
  ],
]) {
  test(`${name} shows named panels before data arrives`, () => {
    const { render } = dashboard(name)
    const markup = render()
    for (const label of [...labels, 'dashboard-header', 'common.loading']) {
      assert.ok(markup.includes(label), label)
    }
    assert.equal(
      /N\/A|NaN|>0%?<|project\.noParamData|project\.emptyStates|project\.seo\.connectGSC/.test(
        markup,
      ),
      false,
    )
  })
}

test('CAPTCHA summary can finish before its chart, with real zero counts and unavailable data', () => {
  const { render, query, set } = dashboard('Captcha')
  render()
  assert.equal(query('summary').queryKey[4].includeBreakdowns, false)
  set('summary', {
    current: { generated: 137, passed: 0, passRate: null, solveP50: 0 },
  })
  const summaryOnly = render()
  assert.ok(summaryOnly.includes('>137<'))
  assert.ok(summaryOnly.includes('>0<'))
  assert.ok(summaryOnly.includes('common.notAvailable'))
  assert.ok(summaryOnly.includes('common.loading'))
  set('timeseries', [{ timestamp: '2026-01-01T00:00:00Z', generated: 137 }])
  assert.ok(render().includes('captcha-chart'))
})

test('an uncached Bots panel can resolve while the chart is pending and the summary fails', () => {
  const { render, queries, set, query, client } = dashboard('Bots')
  render()
  const panels = queries().filter(({ queryKey }) => queryKey[3] === 'breakdown')
  assert.deepEqual(
    panels.map(({ queryKey }) => queryKey[4].dimension),
    ['providers', 'purposes', 'pages', 'countries'],
  )
  client.setQueryData(panels[2].queryKey, {
    data: [{ name: '/pricing', count: 32, blocked: 4 }],
    meta: { pid: 'demo', requests: 120 },
  })
  query('summary').setState({ status: 'error', error: new Error('failed') })
  const partial = render()
  assert.ok(partial.includes('/pricing'))
  assert.ok(partial.includes('project.refreshStats'))
  assert.ok(partial.includes('common.loading'))
  set('timeseries', { x: ['2026-01-01'], allowed: [28], blocked: [4] })
  assert.ok(render().includes('bot-activity'))
})

test('AI referrals are still visible with no bot activity', () => {
  const { render, set } = dashboard('Bots', 'botScope=ai')
  render()
  set('summary', { total: 0 })
  set('referrals', [{ provider: 'OpenAI', sessions: 23 }])
  const markup = render()
  assert.ok(markup.includes('project.bots.referrals'))
  assert.ok(markup.includes('OpenAI'))
  assert.ok(!markup.includes('project.bots.panels.pages'))
})

test('Bots uses the dashboard filter bar and keeps Traffic filters separate', () => {
  const { render, queries, query, set } = dashboard(
    'Bots',
    'botScope=ai&botProvider=Apple&botPage=/uk/demo&botCountry=US&botPurpose=ai_search&page=/other',
  )
  const markup = render()
  for (const value of [
    'Apple',
    '/uk/demo',
    'United States',
    'project.bots.purposes.ai_search',
  ]) {
    assert.ok(markup.includes(value), value)
  }
  assert.ok(!markup.includes('project.segmentUnsupportedFilters'))
  const expected = [
    { dimension: 'provider', operator: 'is', value: 'Apple' },
    { dimension: 'page', operator: 'is', value: '/uk/demo' },
    { dimension: 'country', operator: 'is', value: 'US' },
    { dimension: 'purpose', operator: 'is', value: 'ai_search' },
  ]
  for (const { queryKey } of queries()) {
    assert.deepEqual(queryKey[4].filters, expected)
  }
  assert.equal(query('referrals').options.enabled, false)
  const target = (key) =>
    new URLSearchParams(
      context.links.find(({ label }) => label === 'project.' + key).to.search,
    )
  const toggled = target('toggleFilterToIsNot')
  assert.equal(toggled.get('!botProvider'), 'Apple')
  assert.equal(toggled.has('botProvider'), false)
  const removed = target('removeFilter')
  assert.equal(removed.has('botProvider'), false)
  assert.equal(removed.get('botPage'), '/uk/demo')
  assert.deepEqual(Object.fromEntries(target('resetFilters')), {
    tab: 'bots',
    botScope: 'ai',
    page: '/other',
  })
  set('summary', { total: 0 })
  assert.ok(render().includes('project.bots.emptyState.clearFilters'))
})

test('search and panel links round-trip repeated bot filters without changing Traffic', () => {
  const { getFiltersUrlParams } = load(
    '~/pages/Project/View/components/SearchFilters',
  )
  const { parseFiltersFromUrl, removeFiltersFromUrl, toggleFilterInUrl } = load(
    '~/utils/analyticsUrl',
  )
  const original = new URLSearchParams(
    'tab=bots&botScope=blocked&botCountry=GB&~page=/traffic&period=4w',
  )
  const filters = [
    { dimension: 'country', operator: 'is_not', value: 'US' },
    { dimension: 'page', operator: 'contains', value: '/help & docs' },
    { dimension: 'provider', operator: 'contains_not', value: 'Apple' },
  ]
  const applied = getFiltersUrlParams([], filters, true, original)
  assert.deepEqual(parseFiltersFromUrl(applied), filters)
  const added = toggleFilterInUrl(applied, 'page', '/pricing')
  assert.equal(added.get('botPage'), '/pricing')
  assert.equal(added.get('~botPage'), '/help & docs')
  const removed = toggleFilterInUrl(added, 'page', '/help & docs')
  assert.equal(removed.has('~botPage'), false)
  assert.equal(removed.get('botPage'), '/pricing')
  removed.set('tab', 'traffic')
  assert.deepEqual(parseFiltersFromUrl(removed), [
    { dimension: 'page', operator: 'contains', value: '/traffic' },
  ])
  assert.equal(removeFiltersFromUrl(removed).get('botPage'), '/pricing')
})

test('SEO waits for connection status before starting queries and handles a disconnected project', () => {
  const { render, queries, query, set } = dashboard('SEO')
  render()
  assert.ok(
    queries().every(
      (item) => item === query('status') || item.options.enabled === false,
    ),
  )
  set('status', { connected: true, property: 'swetrix.test' })
  render()
  assert.equal(query('summary').options.enabled, true)
  set('summary', {
    current: { clicks: 61, impressions: 812, ctr: 7.51, position: 2 },
  })
  assert.ok(render().includes('>61<'))
  set('status', { connected: false, property: null })
  assert.ok(render().includes('project.seo.connectGSC'))
})

test('error panels load with the selected error and time bucket while details are pending', () => {
  const eid = 'a'.repeat(32)
  const { render, queries, query } = dashboard('Errors', 'eid=' + eid)
  const markup = render()
  assert.ok(markup.includes('project.affectedSessionsList'))
  assert.ok(markup.includes('project.devices'))
  assert.equal(query('details').queryKey[5].includeBreakdowns, false)
  const params = queries()
    .filter(({ queryKey }) => queryKey[3] === 'breakdown-details')
    .map(({ queryKey }) => queryKey[4])
  assert.ok(params.length >= 4)
  for (const panel of params) {
    assert.equal(panel.eid, eid)
    assert.equal(panel.timeBucket, 'day')
  }
})

test('the router skips account and project reloads between client tabs while retaining required loader reads', () => {
  const { getProjectTab, shouldRevalidateRoot, shouldRevalidateProject } = load(
    '~/utils/projectNavigation',
  )
  const args = (next, current = '/projects/demo?tab=traffic') => ({
    currentUrl: new URL(current, 'https://swetrix.test'),
    nextUrl: new URL(next, 'https://swetrix.test'),
    defaultShouldRevalidate: true,
  })
  for (const tab of [
    'bots',
    'performance',
    'captcha',
    'seo',
    'traffic',
    'errors',
    'sessions',
    'journeys',
    'profiles',
    'funnels',
  ]) {
    const change = args(
      '/projects/demo?tab=' + tab + '&period=4w',
      '/projects/demo?tab=goals',
    )
    assert.equal(shouldRevalidateProject(change), false)
    assert.equal(shouldRevalidateRoot(change), false)
  }
  for (const tab of ['goals', 'featureFlags', 'replays']) {
    assert.equal(
      shouldRevalidateProject(args('/projects/demo?tab=' + tab)),
      true,
    )
  }
  for (const change of [
    args('/projects/demo?tab=traffic'),
    args('/projects/another?tab=traffic'),
    args('/projects/demo?tab=bots&password=changed'),
    { ...args('/projects/demo?tab=bots'), formAction: '/projects/demo' },
  ]) {
    assert.equal(shouldRevalidateProject(change), true)
    assert.equal(shouldRevalidateRoot(change), true)
  }
  assert.equal(shouldRevalidateRoot(args('/demo?tab=bots', '/demo')), false)
  assert.equal(
    shouldRevalidateRoot(args('/dashboard?page=2', '/dashboard')),
    true,
  )
  assert.equal(getProjectTab(new URLSearchParams('tab=constructor')), 'traffic')
})

test('same-panel refreshes retain rows but changing the dimension or error drops them', () => {
  const { render, queries } = dashboard('Errors', 'eid=' + 'a'.repeat(32))
  render()
  const panel = queries().find(
    ({ queryKey }) =>
      queryKey[3] === 'breakdown-details' &&
      queryKey[4].dimension === 'country',
  )
  const rows = { pages: [{ data: [{ value: 'GB', occurrences: 5 }] }] }
  const previous = (changes) =>
    panel.options.placeholderData(rows, {
      queryKey: [
        ...panel.queryKey.slice(0, 4),
        { ...panel.queryKey[4], ...changes },
      ],
    })
  assert.equal(previous({ period: '4w' }), rows)
  assert.equal(previous({ dimension: 'region' }), undefined)
  assert.equal(previous({ eid: 'b'.repeat(32) }), undefined)
})

test('opening SEO keeps the Traffic interval and picks a Search Console compatible bucket', () => {
  const { getProjectTimeBucket } = load('~/utils/projectNavigation')
  assert.equal(getProjectTimeBucket('seo', 'minute', ['minute']), 'hour')
  assert.equal(getProjectTimeBucket('seo', null, ['hour', 'day']), 'day')
  assert.equal(getProjectTimeBucket('seo', 'hour', ['hour', 'day']), 'hour')
  assert.equal(getProjectTimeBucket('traffic', null, ['hour', 'day']), 'hour')
  assert.equal(getProjectTimeBucket('traffic', 'minute', ['minute']), 'minute')
})

test('cached CAPTCHA numbers remain visible on refresh and a chart failure can be retried separately', () => {
  const { render, query, set } = dashboard('Captcha')
  render()
  set('summary', {
    current: { generated: 873, passed: 850, passRate: 97.4, solveP50: 3 },
  })
  query('summary').setState({ fetchStatus: 'fetching' })
  query('timeseries').setState({
    status: 'error',
    error: new Error('chart failed'),
  })
  const markup = render()
  assert.ok(markup.includes('>873<'))
  assert.ok(markup.includes('indeterminate-bar'))
  assert.ok(markup.includes('project.refreshStats'))
  assert.ok(markup.includes('project.panelTabs.solve_time'))
})

test('expanded funnels keep the steps visible on failure and never reuse another funnel’s results', () => {
  const { render, queries } = dashboard('Funnels', 'funnelId=pricing')
  const pending = render()
  assert.ok(pending.includes('Pricing visits'))
  assert.ok(pending.includes('common.loading'))
  const chart = queries().find(({ queryKey }) => queryKey[2] === 'funnel')
  assert.equal(
    chart.options.placeholderData(
      {},
      { queryKey: ['v2', 'demo', 'funnel', 'other', {}] },
    ),
    undefined,
  )
  chart.setState({ status: 'error', error: new Error('failed') })
  const failed = render()
  assert.ok(failed.includes('Pricing visits'))
  assert.ok(failed.includes('project.refreshStats'))
  assert.ok(!failed.includes('project.noData'))
})

test('Performance does not read the previous chart as a different aggregation', () => {
  const { render, query } = dashboard('Performance')
  render()
  const chart = query('timeseries')
  const previous = { data: [{ timestamp: '2026-01-01', dns: 2 }] }
  const params = chart.queryKey[4]
  const reuse = (changes) =>
    chart.options.placeholderData(previous, {
      queryKey: [...chart.queryKey.slice(0, 4), { ...params, ...changes }],
    })
  assert.equal(reuse({ period: '4w' }), previous)
  assert.equal(reuse({ measure: 'quantiles' }), undefined)
  assert.equal(reuse({ timeBucket: 'hour' }), undefined)
})
