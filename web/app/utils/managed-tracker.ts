import {
  API_URL,
  isBrowser,
  isSelfhosted,
  isStaging,
  MAIN_URL,
} from '~/lib/constants'

function publicBaseURL(value?: string): string {
  if (!value) return ''
  try {
    const url = new URL(value)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hostname.includes('*') ||
      url.search ||
      url.hash
    )
      return ''
    return url.origin + url.pathname.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

const scriptBase =
  isSelfhosted || isStaging
    ? publicBaseURL(
        isBrowser ? window.REMIX_ENV?.BASE_URL : process.env.BASE_URL,
      )
    : MAIN_URL

const apiBase = isSelfhosted
  ? scriptBase && `${scriptBase}/backend/v1`
  : isStaging
    ? publicBaseURL(API_URL)
    : 'https://api.swetrix.com'

export const TRACKER_SCRIPT_ORIGIN = apiBase ? scriptBase : ''
export const PUBLIC_TRACKER_LOG_URL = apiBase ? `${apiBase}/log` : ''

export function getManagedTrackingSnippet(pid: string, proxyHostname?: string) {
  if (!TRACKER_SCRIPT_ORIGIN) return null
  let proxy = ''
  if (proxyHostname !== undefined) {
    if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(proxyHostname)) return null
    const origin = publicBaseURL(`https://${proxyHostname}`)
    if (!origin) return null
    proxy = ` data-api-url="${origin}/log"`
  }
  return `<script defer crossorigin="anonymous" src="${TRACKER_SCRIPT_ORIGIN}/p/${encodeURIComponent(pid)}.js"${proxy}></script>`
}
