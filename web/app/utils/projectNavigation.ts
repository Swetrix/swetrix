import type { ShouldRevalidateFunctionArgs } from 'react-router'

import {
  PROJECT_TABS,
  stripLangFromPath,
  type TimeBucket,
} from '~/lib/constants'

export const getProjectTab = (params: URLSearchParams) => {
  const tab = params.get('tab') as keyof typeof PROJECT_TABS
  return Object.hasOwn(PROJECT_TABS, tab) ? tab : PROJECT_TABS.traffic
}

export const getProjectTimeBucket = (
  tab: keyof typeof PROJECT_TABS,
  requested: string | null,
  available: TimeBucket[] = [],
): TimeBucket => {
  const buckets =
    tab === PROJECT_TABS.seo
      ? available.filter((bucket) => bucket !== 'minute')
      : available
  const selected = buckets.find((bucket) => bucket === requested)
  if (selected) return selected
  if (tab === PROJECT_TABS.seo) {
    if (!buckets.length) return 'hour'
    if (buckets.includes('day')) return 'day'
  }
  return buckets[0] || 'day'
}

export const hasTabLoader = (tab: keyof typeof PROJECT_TABS) =>
  tab === PROJECT_TABS.replays ||
  tab === PROJECT_TABS.featureFlags ||
  tab === PROJECT_TABS.goals

const isDashboardQueryChange = ({
  currentUrl,
  nextUrl,
  formAction,
}: ShouldRevalidateFunctionArgs) =>
  !formAction &&
  currentUrl.pathname === nextUrl.pathname &&
  currentUrl.search !== nextUrl.search &&
  currentUrl.searchParams.get('lng') === nextUrl.searchParams.get('lng') &&
  currentUrl.searchParams.get('password') ===
    nextUrl.searchParams.get('password')

export const shouldRevalidateRoot = (args: ShouldRevalidateFunctionArgs) => {
  if (
    isDashboardQueryChange(args) &&
    /^\/(?:demo|projects\/[^/]+)\/?$/.test(
      stripLangFromPath(args.nextUrl.pathname),
    )
  ) {
    return false
  }
  return args.defaultShouldRevalidate
}

export const shouldRevalidateProject = (args: ShouldRevalidateFunctionArgs) => {
  const { currentUrl, nextUrl } = args
  if (
    currentUrl.pathname !== nextUrl.pathname ||
    currentUrl.searchParams.get('password') !==
      nextUrl.searchParams.get('password')
  ) {
    return true
  }
  if (!isDashboardQueryChange(args)) return args.defaultShouldRevalidate
  return hasTabLoader(getProjectTab(args.nextUrl.searchParams))
}
