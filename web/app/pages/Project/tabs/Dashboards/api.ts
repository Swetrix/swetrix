import { PROJECT_TWO_FACTOR_REQUIRED_EVENT } from '~/api/v2/client'
import type { Dashboard } from './types'

async function request<T>(
  pid: string,
  init: RequestInit,
  id?: string,
): Promise<T> {
  const url = `/api/dashboards/${encodeURIComponent(pid)}${id ? '?dashboardId=' + encodeURIComponent(id) : ''}`
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json' },
  })
  const result = await response.json()
  if (!response.ok) {
    if (result?.twoFactorRequiredBy) {
      window.dispatchEvent(
        new CustomEvent(PROJECT_TWO_FACTOR_REQUIRED_EVENT, { detail: pid }),
      )
    }
    throw new Error(result?.error || response.statusText)
  }
  return result
}

export const getDashboards = (pid: string, signal: AbortSignal) =>
  request<Dashboard[]>(pid, { signal })
export const saveDashboard = (pid: string, { id, name, widgets }: Dashboard) =>
  request<Dashboard>(
    pid,
    {
      method: id ? 'PATCH' : 'POST',
      body: JSON.stringify({ name: name.trim(), widgets }),
    },
    id,
  )
export const deleteDashboard = (pid: string, id: string) =>
  request<null>(pid, { method: 'DELETE' }, id)
