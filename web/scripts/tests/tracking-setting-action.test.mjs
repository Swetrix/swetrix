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

async function submit(isSelfhosted, reply) {
  const invalidated = []
  const discardedLoads = []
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
      fetch: async () => {
        if (reply instanceof Error) throw reply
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
      body: new URLSearchParams({
        intent: 'update-tracking-setting',
        field: 'errors',
        value: 'false',
      }),
    }),
  })
  return { result, invalidated, discardedLoads }
}

test('confirmed saves invalidate the managed script for both editions', async () => {
  for (const isSelfhosted of [true, false]) {
    const { result, invalidated } = await submit(isSelfhosted, {
      status: 200,
      body: {},
    })
    assert.equal(result.data.success, true)
    assert.deepEqual(invalidated, [projectId])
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
