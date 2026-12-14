import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileTestModule } from './compile-test-module.mjs'

const create = compileTestModule(
  new URL('../../app/routes/api.dashboards.$id.ts', import.meta.url),
)
const projectId = 'abcdefghijkl'
const id = crypto.randomUUID()
const input = { name: 'Site health', widgets: [] }
function setup(status = 200) {
  const calls = []
  const { loader, action } = create({
    URL,
    require: (name) => {
      if (name === 'react-router')
        return { data: (payload, options) => ({ payload, ...options }) }
      if (name === '~/utils/session.server')
        return {
          redirectIfNotAuthenticated: (request) =>
            assert.ok(request.headers.get('cookie')),
          createHeadersWithCookies: (cookies) =>
            new Headers({ 'Set-Cookie': cookies[0] }),
        }
      assert.equal(name, '~/api/api.server')
      return {
        serverFetch: async (request, path, options) => {
          calls.push({ path, ...options })
          return {
            status,
            cookies: ['refreshed'],
            data: status === 204 ? null : [input],
          }
        },
      }
    },
  })
  function invoke(method, dashboardId = '', extraHeaders = {}) {
    const request = new Request(
      'https://swetrix.test/api/dashboards/' +
        projectId +
        (dashboardId ? '?dashboardId=' + encodeURIComponent(dashboardId) : ''),
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          cookie: 'session',
          ...extraHeaders,
        },
        body:
          method === 'GET' || method === 'DELETE'
            ? undefined
            : JSON.stringify(input),
      },
    )
    return (method === 'GET' ? loader : action)({
      request,
      params: { id: projectId },
    })
  }
  return { calls, invoke }
}

test('dashboard proxy forwards authenticated requests to the owning project and preserves cookies', async () => {
  const { calls, invoke } = setup()
  const result = await invoke('GET')
  assert.equal(result.headers.get('Cache-Control'), 'private, no-store')
  assert.equal(result.headers.get('Set-Cookie'), 'refreshed')
  await invoke('POST')
  await invoke('PATCH', id)
  const path = 'project/' + projectId + '/dashboards'
  assert.deepEqual(calls, [
    { path },
    { path, method: 'POST', body: input },
    { path: path + '/' + id, method: 'PATCH', body: input },
  ])
  const deletion = setup(204)
  const removed = await deletion.invoke('DELETE', id)
  assert.equal(removed.status, 200)
  assert.equal(removed.payload, null)
  assert.equal(deletion.calls[0].method, 'DELETE')
  assert.equal(deletion.calls[0].path, path + '/' + id)
})

test('dashboard proxy rejects invalid mutations before calling the API', async () => {
  const { calls, invoke } = setup()
  assert.equal((await invoke('POST', id)).status, 400)
  assert.equal((await invoke('PATCH')).status, 400)
  assert.equal((await invoke('DELETE', 'other/path')).status, 400)
  assert.equal(
    (await invoke('POST', '', { 'sec-fetch-site': 'cross-site' })).status,
    403,
  )
  assert.equal(
    (await invoke('PATCH', id, { 'Content-Type': 'text/plain' })).status,
    403,
  )
  assert.equal(calls.length, 0)
})
