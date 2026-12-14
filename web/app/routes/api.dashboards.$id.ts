import {
  data,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router'
import { serverFetch } from '~/api/api.server'
import {
  createHeadersWithCookies,
  redirectIfNotAuthenticated,
} from '~/utils/session.server'

const respond = (result: Awaited<ReturnType<typeof serverFetch>>) => {
  const headers = createHeadersWithCookies(result.cookies)
  headers.set('Cache-Control', 'private, no-store')
  return data(
    result.error
      ? { error: result.error, twoFactorRequiredBy: result.twoFactorRequiredBy }
      : result.data,
    {
      status: result.status === 204 ? 200 : result.status,
      headers,
    },
  )
}

const projectIdPattern = /^[a-zA-Z0-9-]{1,64}$/
const invalidRequest = () => data({ error: 'Invalid request' }, { status: 400 })

export async function loader({ request, params }: LoaderFunctionArgs) {
  redirectIfNotAuthenticated(request)
  if (!params.id || !projectIdPattern.test(params.id)) return invalidRequest()
  return respond(await serverFetch(request, `project/${params.id}/dashboards`))
}

export async function action({ request, params }: ActionFunctionArgs) {
  redirectIfNotAuthenticated(request)
  const origin = request.headers.get('origin')
  const site = request.headers.get('sec-fetch-site')
  if (
    site === 'cross-site' ||
    (site !== 'same-origin' &&
      origin &&
      origin !== new URL(request.url).origin) ||
    request.headers.get('content-type')?.split(';')[0] !== 'application/json'
  ) {
    return data(
      { error: 'Invalid request origin or content type' },
      { status: 403 },
    )
  }
  if (!params.id || !projectIdPattern.test(params.id)) return invalidRequest()
  const { method } = request
  const id = new URL(request.url).searchParams.get('dashboardId')
  if (
    (method !== 'POST' && method !== 'PATCH' && method !== 'DELETE') ||
    (method === 'POST' ? id !== null : !id || !/^[a-zA-Z0-9-]{1,64}$/.test(id))
  )
    return invalidRequest()

  const body =
    method === 'DELETE' ? undefined : await request.json().catch(() => null)
  if (
    method !== 'DELETE' &&
    (!body || typeof body !== 'object' || Array.isArray(body))
  )
    return invalidRequest()
  const path = `project/${params.id}/dashboards${id ? '/' + id : ''}`
  return respond(await serverFetch(request, path, { method, body }))
}
