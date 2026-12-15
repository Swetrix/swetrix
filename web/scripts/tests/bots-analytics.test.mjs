import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QueryClient, QueryObserver, queryOptions } from '@tanstack/react-query'

import { compileTestModule } from './compile-test-module.mjs'

const loadClient = compileTestModule(
  new URL('../../app/api/v2/client.ts', import.meta.url),
)
const loadEndpoints = compileTestModule(
  new URL('../../app/api/v2/endpoints.ts', import.meta.url),
)
const loadQueries = compileTestModule(
  new URL('../../app/hooks/v2/useBotQueries.ts', import.meta.url),
)

const params = {
  scope: 'ai',
  filters: [
    { dimension: 'provider', operator: 'is', value: 'OpenAI' },
    { dimension: 'page', operator: 'contains', value: '/pricing & plans' },
    { dimension: 'country', operator: 'is_not', value: 'GB' },
  ],
  timezone: 'Europe/London',
  timeBucket: 'day',
  from: '2026-03-01',
  to: '2026-03-30',
}

function queries(fetch) {
  const client = loadClient({
    URLSearchParams,
    fetch,
    require: () => ({ getProjectPassword: () => 'password' }),
  })
  const endpoints = loadEndpoints({ require: () => client })

  return loadQueries({
    require: (id) => {
      if (id === '~/api/v2/endpoints') return endpoints
      if (id === '@tanstack/react-query')
        return { queryOptions, useQuery: (opts) => opts }
      assert.equal(id, '~/providers/CurrentProjectProvider')
      return { useCurrentProject: () => ({ id: 'demo' }) }
    },
  })
}

test('Bots requests cache each panel separately and preserve project access and filters', async () => {
  const calls = []
  const hooks = queries(async (url, { headers, signal }) => {
    const { pathname, searchParams } = new URL(url, 'https://swetrix.test')
    const dimension = searchParams.get('dimension')
    searchParams.delete('dimension')
    assert.deepEqual(Object.fromEntries(searchParams), {
      ...params,
      filters: JSON.stringify(params.filters),
    })
    assert.equal(headers['x-password'], 'password')
    assert.ok(signal instanceof AbortSignal)
    calls.push([pathname, dimension])
    return Response.json({ data: dimension, meta: { pid: 'demo' } })
  })
  const cache = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  })
  const panels = [
    hooks.useBotSummaryQuery(params),
    hooks.useBotTimeseriesQuery(params),
    hooks.useBotReferralsQuery(params),
    hooks.useBotBreakdownQuery({ ...params, dimension: 'providers' }, true),
    hooks.useBotBreakdownQuery({ ...params, dimension: 'bots' }, true),
  ]

  await Promise.all(panels.map((panel) => cache.fetchQuery(panel)))
  await cache.fetchQuery(panels[3])
  assert.deepEqual(calls, [
    ['/api/v2/projects/demo/bots/summary', null],
    ['/api/v2/projects/demo/bots/timeseries', null],
    ['/api/v2/projects/demo/bots/referrals', null],
    ['/api/v2/projects/demo/bots/breakdown', 'providers'],
    ['/api/v2/projects/demo/bots/breakdown', 'bots'],
  ])
  const observer = new QueryObserver(cache, panels[3])
  assert.equal(observer.getCurrentResult().data.data, 'providers')
  observer.setOptions(
    hooks.useBotBreakdownQuery({ ...params, dimension: 'pages' }, true),
  )
  assert.equal(observer.getCurrentResult().isPending, true)
  assert.equal(observer.getCurrentResult().data, undefined)
  await cache.invalidateQueries({ queryKey: ['v2', 'demo'] })
  for (const { queryKey } of panels) {
    assert.ok(cache.getQueryState(queryKey).isInvalidated)
  }
  cache.clear()
})

test('Bots defers offscreen breakdowns and only requests applicable AI referrals', () => {
  const hooks = queries()
  assert.equal(
    hooks.useBotBreakdownQuery({ ...params, dimension: 'countries' }, false)
      .enabled,
    false,
  )
  assert.equal(hooks.useBotReferralsQuery(params).enabled, true)
  for (const filter of [
    { scope: 'blocked' },
    { scope: 'all' },
    {
      filters: [
        { dimension: 'purpose', operator: 'is_not', value: 'ai_answer' },
      ],
    },
  ]) {
    assert.equal(
      hooks.useBotReferralsQuery({ ...params, ...filter }).enabled,
      false,
    )
  }
})
