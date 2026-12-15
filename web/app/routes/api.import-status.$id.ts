import { data, type LoaderFunctionArgs } from 'react-router'

import { serverFetch } from '~/api/api.server'
import {
  createHeadersWithCookies,
  getProjectPasswordCookie,
} from '~/utils/session.server'

function computeDateRangeForPeriod(
  period: string,
  from?: string,
  to?: string,
): { from: string; to: string } | null {
  if (from || to) {
    if (!from || !to) return null
    const start = new Date(from)
    const end = new Date(to)
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()))
      return null
    return {
      from: `${start.toISOString().slice(0, 10)} 00:00:00`,
      to: `${end.toISOString().slice(0, 10)} 23:59:59`,
    }
  }

  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`

  const subtract = (ms: number) => new Date(now.getTime() - ms)
  const MS_HOUR = 3_600_000
  const MS_DAY = 86_400_000

  const periodMap: Record<string, () => { from: string; to: string }> = {
    '1h': () => ({ from: fmt(subtract(MS_HOUR)), to: fmt(now) }),
    today: () => {
      const start = new Date(now)
      start.setUTCHours(0, 0, 0, 0)
      return { from: fmt(start), to: fmt(now) }
    },
    yesterday: () => {
      const dayStart = new Date(now.getTime() - MS_DAY)
      dayStart.setUTCHours(0, 0, 0, 0)
      const dayEnd = new Date(now.getTime() - MS_DAY)
      dayEnd.setUTCHours(23, 59, 59, 999)
      return { from: fmt(dayStart), to: fmt(dayEnd) }
    },
    '1d': () => ({ from: fmt(subtract(MS_DAY)), to: fmt(now) }),
    '7d': () => ({ from: fmt(subtract(7 * MS_DAY)), to: fmt(now) }),
    '4w': () => ({ from: fmt(subtract(28 * MS_DAY)), to: fmt(now) }),
    '3M': () => ({ from: fmt(subtract(90 * MS_DAY)), to: fmt(now) }),
    '12M': () => ({ from: fmt(subtract(365 * MS_DAY)), to: fmt(now) }),
    '24M': () => ({ from: fmt(subtract(730 * MS_DAY)), to: fmt(now) }),
    all: () => ({ from: '2020-01-01 00:00:00', to: fmt(now) }),
  }

  return Object.hasOwn(periodMap, period) ? periodMap[period]() : null
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { id } = params
  if (!id || !/^[a-zA-Z0-9-]{1,64}$/.test(id)) {
    return data(false, { status: 400 })
  }
  const { searchParams } = new URL(request.url)
  const range = computeDateRangeForPeriod(
    searchParams.get('period') || '7d',
    searchParams.get('from') || undefined,
    searchParams.get('to') || undefined,
  )
  if (!range) return false

  const password =
    request.headers.get('x-password') || getProjectPasswordCookie(request, id)
  const result = await serverFetch<{ hasImportedData: boolean }>(
    request,
    `data-import/${id}/has-imported-data?${new URLSearchParams(range)}`,
    { headers: password ? { 'x-password': password } : undefined },
  )
  return data(result.data?.hasImportedData === true, {
    status: result.status,
    headers: createHeadersWithCookies(result.cookies),
  })
}
