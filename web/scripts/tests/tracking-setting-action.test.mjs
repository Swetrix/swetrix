import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { data } from 'react-router'
import ts from 'typescript'

function compile(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  return ts.transpileModule(source, {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
}

const api = compile('../../app/api/api.server.ts')
const route = compile('../../app/routes/projects.settings.$id.tsx')
const projectId = 'Project12345'
const change = {
  intent: 'update-tracking-setting',
  field: 'errors',
  value: 'false',
}

async function submit(isSelfhosted, reply, form = change) {
  const invalidated = []
  const discardedLoads = []
  const requests = []
  const modules = {
    'react-router': { data },
    '~/lib/constants': { API_URL: 'https://api.example/', isSelfhosted },
    '~/lib/models/Project': { DEFAULT_TRACKING_SETTINGS: { errors: true } },
    '~/utils/managed-script-cache.server': {
      invalidateManagedScript: (id) => invalidated.push(id),
      discardPendingManagedScriptLoad: (id) => discardedLoads.push(id),
    },
    '~/utils/session.server': {
      redirectIfNotAuthenticated() {},
      getAccessToken: () => 'test',
      createHeadersWithCookies: () => new Headers(),
    },
  }
  function load(code) {
    const exports = {}
    runInNewContext(code, {
      exports,
      require: (name) => modules[name] ?? {},
      FormData,
      AbortController,
      setTimeout,
      clearTimeout,
      fetch: async (url, { method, body }) => {
        requests.push({ url, method, body: body && JSON.parse(body) })
        if (reply instanceof Error) throw reply
        if (reply.status === 204) return new Response(null, { status: 204 })
        return Response.json(reply.body, { status: reply.status })
      },
    })
    return exports
  }
  modules['~/api/api.server'] = load(api)
  const { action } = load(route)
  const result = await action({
    params: { id: projectId },
    request: new Request('https://app.example', {
      method: 'POST',
      body: new URLSearchParams(form),
    }),
  })
  return { result, invalidated, discardedLoads, requests }
}

test('confirmed saves invalidate the managed script for both editions', async () => {
  for (const isSelfhosted of [true, false]) {
    const { result, invalidated, requests } = await submit(isSelfhosted, {
      status: 200,
      body: {},
    })
    assert.equal(result.data.success, true)
    assert.deepEqual(requests[0].body, { trackingSettings: { errors: false } })
    assert.deepEqual(invalidated, [projectId])
  }
})

test('enabling and disabling a project updates its status and evicts the script', async () => {
  for (const isSelfhosted of [true, false]) {
    for (const active of [true, false]) {
      const { result, invalidated, requests } = await submit(
        isSelfhosted,
        { status: 200, body: { active } },
        { intent: 'update-project', active: String(active) },
      )
      assert.deepEqual(requests, [
        {
          url: `https://api.example/project/${projectId}`,
          method: 'PUT',
          body: { active },
        },
      ])
      assert.equal(result.data.success, true)
      assert.deepEqual(invalidated, [projectId])
    }
  }
})

test('unconfirmed project status changes do not report success', async () => {
  const { result, invalidated, discardedLoads } = await submit(
    true,
    { status: 202, body: { status: 'unconfirmed' } },
    { intent: 'update-project', active: 'false' },
  )
  assert.equal(result.data.trackingSaveUnconfirmed, true)
  assert.equal(result.data.success, undefined)
  assert.deepEqual(invalidated, [])
  assert.deepEqual(discardedLoads, [projectId])
})

test('only successful deletion evicts a cached script', async () => {
  for (const status of [204, 400]) {
    const { invalidated } = await submit(
      false,
      { status, body: {} },
      {
        intent: 'delete-project',
      },
    )
    assert.deepEqual(invalidated, status === 204 ? [projectId] : [])
  }
})

test('unrelated settings preserve both the project status and the script cache', async () => {
  const { requests, invalidated } = await submit(
    false,
    { status: 200, body: {} },
    { intent: 'update-project', name: 'Example' },
  )
  assert.deepEqual(requests[0].body, { name: 'Example' })
  assert.deepEqual(invalidated, [])
})

test('invalid tracking fields and booleans fail before contacting the API', async () => {
  for (const form of [
    { ...change, field: 'constructor' },
    { ...change, value: 'yes' },
    { intent: 'update-project', active: 'off' },
  ]) {
    const { requests, result, invalidated } = await submit(false, null, form)
    assert.equal(result.init.status, 400)
    assert.deepEqual(requests, [])
    assert.deepEqual(invalidated, [])
  }
})

test('Community keeps the cache when the save is pending or its response is lost', async () => {
  for (const reply of [
    { status: 202, body: {} },
    new DOMException('Timed out', 'AbortError'),
    { status: 504, body: {} },
  ]) {
    const { result, invalidated, discardedLoads } = await submit(true, reply)
    assert.equal(result.init.status, 202)
    assert.equal(result.data.trackingSaveUnconfirmed, true)
    assert.equal(result.data.success, undefined)
    assert.equal(result.data.error, undefined)
    assert.deepEqual(invalidated, [])
    assert.deepEqual(discardedLoads, [projectId])
  }
})

test('definitive errors and Cloud timeouts retain their error responses', async () => {
  for (const [isSelfhosted, reply] of [
    [true, { status: 400, body: { message: 'Invalid settings' } }],
    [false, new DOMException('Timed out', 'AbortError')],
  ]) {
    const { result, invalidated } = await submit(isSelfhosted, reply)
    assert.ok(result.data.error)
    assert.equal(result.data.trackingSaveUnconfirmed, undefined)
    assert.deepEqual(invalidated, [])
  }
})
