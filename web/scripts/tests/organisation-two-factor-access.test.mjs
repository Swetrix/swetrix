import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileTestModule } from './compile-test-module.mjs'

const createApi = compileTestModule(
  new URL('../../app/api/api.server.ts', import.meta.url),
)
const request = new Request('https://swetrix.test/projects/demo')
const denial = () =>
  Response.json(
    {
      code: 'ORGANISATION_2FA_REQUIRED',
      organisationName: 'Example',
      message: 'Example requires two-factor authentication.',
    },
    { status: 403 },
  )

function loadApi(responses) {
  const calls = []
  const api = createApi({
    fetch: async (url) => {
      calls.push(url)
      assert.ok(responses.length, 'unexpected fetch')
      return responses.shift()
    },
    require: (name) => {
      if (name === '~/lib/constants') return { API_URL: 'https://api.test/' }
      assert.equal(name, '~/utils/session.server')
      return {
        getAccessToken: () => 'access',
        getRefreshToken: () => 'refresh',
        createAuthCookies: () => ['refreshed'],
        clearAuthCookies: () => ['cleared'],
        isPersistentSession: () => true,
      }
    },
    AbortController,
    FormData,
    Response,
    setTimeout,
    clearTimeout,
  })
  return { api, calls }
}

test('a project 2FA denial preserves the session and identifies the organisation', async () => {
  const { api, calls } = loadApi([denial()])
  const result = await api.serverFetch(request, 'project/demo')
  assert.equal(result.status, 403)
  assert.equal(result.twoFactorRequiredBy, 'Example')
  assert.equal(result.cookies.length, 0)
  assert.equal(calls.length, 1)
})

test('an expired token can refresh before a project 2FA denial', async () => {
  const { api, calls } = loadApi([
    new Response(null, { status: 401 }),
    Response.json({ accessToken: 'new-token' }),
    denial(),
  ])
  const result = await api.serverFetch(request, 'project/demo')
  assert.equal(result.status, 403)
  assert.equal(result.twoFactorRequiredBy, 'Example')
  assert.deepEqual([...result.cookies], ['refreshed'])
  assert.equal(calls.length, 3)
})

test('streaming endpoints preserve the session and original 2FA response', async () => {
  const { api, calls } = loadApi([denial()])
  const result = await api.streamingServerFetch(request, 'ai/demo/chat')
  assert.equal(result.status, 403)
  assert.equal((await result.json()).organisationName, 'Example')
  assert.equal(result.headers.get('Set-Cookie'), null)
  assert.equal(calls.length, 1)
})
