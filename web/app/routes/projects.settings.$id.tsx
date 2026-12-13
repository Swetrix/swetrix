import { useTranslation } from 'react-i18next'
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router'
import { data, redirect, useParams } from 'react-router'

import { serverFetch } from '~/api/api.server'
import { getOgImageUrl, isSelfhosted } from '~/lib/constants'
import type { DataWarehouseConnection } from '~/lib/models/DataExport'
import {
  DEFAULT_TRACKING_SETTINGS,
  type Project,
  type DataImport,
  type ProxyDomain,
} from '~/lib/models/Project'
import { Subscriber } from '~/lib/models/Subscriber'
import ProjectSettings from '~/pages/Project/Settings'
import {
  discardPendingManagedScriptLoad,
  invalidateManagedScript,
} from '~/utils/managed-script-cache.server'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'
import { isValidAnalyticsRetentionDays } from '~/utils/validator'
import {
  redirectIfNotAuthenticated,
  createHeadersWithCookies,
} from '~/utils/session.server'

export const meta: MetaFunction<typeof loader> = ({ loaderData: data }) => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')
  const projectName = data?.project?.name || 'Project'
  const title = `${t('project.settings.settings')} ${projectName}`

  return [
    ...getTitle(title),
    ...getDescription(t('description.default')),
    ...getPreviewImage(getOgImageUrl(title, t('description.default'))),
  ]
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  redirectIfNotAuthenticated(request)

  const { id } = params

  if (!id) {
    throw new Response('Project ID is required', { status: 400 })
  }

  const result = await serverFetch<Project>(request, `project/${id}`)

  if (result.error) {
    return redirect('/dashboard')
  }

  return data(
    {
      project: result.data as Project,
      requestOrigin: request.headers.get('origin'),
    },
    { headers: createHeadersWithCookies(result.cookies) },
  )
}

export interface RevenueStatus {
  connected: boolean
  provider?: string
  currency?: string
  lastSyncAt?: string
}

export interface GscStatus {
  connected: boolean
  email?: string | null
  available?: boolean
}

export interface GscProperty {
  siteUrl: string
  permissionLevel?: string
}

export interface ProjectSettingsActionData {
  success?: boolean
  intent?: string
  trackingSaveUnconfirmed?: boolean
  error?: string
  fieldErrors?: {
    name?: string
    origins?: string
    ipBlacklist?: string
    password?: string
    transferEmail?: string
    email?: string
    sessionReplayRetentionDays?: string
  }
  project?: Project
  share?: Project['share']
  subscriber?: Subscriber
  subscribers?: Subscriber[]
  subscribersCount?: number
  revenueStatus?: RevenueStatus
  gscAuthUrl?: string
  gscStatus?: GscStatus
  gscProperties?: GscProperty[]
  dataImports?: DataImport[]
  dataImport?: unknown
  ga4AuthUrl?: string
  ga4Properties?: { propertyId: string; displayName: string }[]
  proxyDomains?: ProxyDomain[]
  proxyDomain?: ProxyDomain
  proxyDomainKeywordWarning?: boolean
  cloudflareSetupAvailable?: boolean
  cloudflareSetupUrl?: string
  shareId?: string
  role?: string
  revenueCurrencyRequestId?: string
  warehouseConnection?: DataWarehouseConnection | null
}

function handleTrackingSave(
  id: string,
  intent: string,
  result: Awaited<ReturnType<typeof serverFetch>>,
) {
  if (
    isSelfhosted &&
    (result.status === 202 ||
      result.transportError ||
      [408, 502, 503, 504].includes(result.status))
  ) {
    discardPendingManagedScriptLoad(id)
    return data<ProjectSettingsActionData>(
      { intent, trackingSaveUnconfirmed: true },
      { status: 202, headers: createHeadersWithCookies(result.cookies) },
    )
  }
  if (!result.error) invalidateManagedScript(id)
  return null
}

export async function action({ request, params }: ActionFunctionArgs) {
  redirectIfNotAuthenticated(request)

  const { id } = params
  const formData = await request.formData()
  const intent = formData.get('intent')?.toString()

  switch (intent) {
    case 'update-tracking-setting': {
      const field = formData.get('field')
      const value = formData.get('value')
      if (
        !id ||
        typeof field !== 'string' ||
        !Object.hasOwn(DEFAULT_TRACKING_SETTINGS, field) ||
        (value !== 'true' && value !== 'false')
      ) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Invalid tracking setting' },
          { status: 400 },
        )
      }

      const result = await serverFetch(
        request,
        `project/${encodeURIComponent(id)}`,
        {
          method: 'PUT',
          body: { trackingSettings: { [field]: value === 'true' } },
        },
      )
      const pending = handleTrackingSave(id, intent, result)
      if (pending) return pending
      return data<ProjectSettingsActionData>(
        result.error
          ? {
              intent,
              error: Array.isArray(result.error)
                ? result.error.join('. ')
                : result.error,
            }
          : { intent, success: true },
        {
          status: result.error ? result.status || 400 : 200,
          headers: createHeadersWithCookies(result.cookies),
        },
      )
    }

    case 'get-data-warehouse':
    case 'save-data-warehouse':
    case 'test-data-warehouse':
    case 'sync-data-warehouse':
    case 'delete-data-warehouse': {
      if (isSelfhosted) {
        return data<ProjectSettingsActionData>(
          {
            intent,
            error: 'Data warehouse connections are available on Swetrix Cloud.',
          },
          { status: 404 },
        )
      }

      if (!id) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Project ID is required' },
          { status: 400 },
        )
      }

      const hasConfiguration =
        intent === 'save-data-warehouse' || intent === 'test-data-warehouse'
      const credentials = formData.get('credentials')?.toString().trim()
      const body = hasConfiguration
        ? {
            gcpProjectId: formData.get('gcpProjectId')?.toString().trim(),
            datasetId: formData.get('datasetId')?.toString().trim(),
            location: formData.get('location')?.toString().trim(),
            tablePrefix: formData.get('tablePrefix')?.toString().trim(),
            startDate: formData.get('startDate')?.toString(),
            enabled: formData.get('enabled') === 'true',
            ...(credentials ? { credentials } : {}),
          }
        : undefined
      const suffix =
        intent === 'test-data-warehouse'
          ? '/test'
          : intent === 'sync-data-warehouse'
            ? '/sync'
            : ''
      const method =
        intent === 'get-data-warehouse'
          ? 'GET'
          : intent === 'delete-data-warehouse'
            ? 'DELETE'
            : intent === 'save-data-warehouse'
              ? 'PUT'
              : 'POST'
      const result = await serverFetch<{
        connection?: DataWarehouseConnection | null
      }>(request, `data-export/${encodeURIComponent(id)}${suffix}`, {
        method,
        body,
        timeoutMs: hasConfiguration ? 60000 : 15000,
      })

      return data<ProjectSettingsActionData>(
        result.error
          ? {
              intent,
              error: Array.isArray(result.error)
                ? result.error.join('. ')
                : result.error,
            }
          : {
              intent,
              success: true,
              ...(result.data && 'connection' in result.data
                ? { warehouseConnection: result.data.connection }
                : {}),
            },
        {
          status: result.error ? result.status || 400 : 200,
          headers: createHeadersWithCookies(result.cookies),
        },
      )
    }

    case 'update-project': {
      const active = formData.get('active')
      if (active !== null && active !== 'true' && active !== 'false') {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Invalid project status' },
          { status: 400 },
        )
      }
      const name = formData.get('name')?.toString()
      const isPublic = formData.has('public')
        ? formData.get('public') === 'true'
        : undefined
      const isPasswordProtected = formData.has('isPasswordProtected')
        ? formData.get('isPasswordProtected') === 'true'
        : undefined
      const password = formData.get('password')?.toString()
      const origins = formData.get('origins')?.toString()
      const ipBlacklist = formData.get('ipBlacklist')?.toString()
      const ipWhitelist = formData.get('ipWhitelist')?.toString()
      const botsProtectionLevel = formData
        .get('botsProtectionLevel')
        ?.toString()
      const countryBlacklist = formData.get('countryBlacklist')?.toString()
      const websiteUrl = formData.get('websiteUrl')?.toString()
      const brandKeywords = formData.get('brandKeywords')?.toString()
      const captchaDifficulty = formData.get('captchaDifficulty')?.toString()
      const analyticsRetentionDays = formData
        .get('analyticsRetentionDays')
        ?.toString()
      const sessionReplayRetentionDays = formData
        .get('sessionReplayRetentionDays')
        ?.toString()
      const rawCaptchaDifficultyMode = formData
        .get('captchaDifficultyMode')
        ?.toString()
      const captchaDifficultyMode =
        rawCaptchaDifficultyMode === 'manual' ||
        rawCaptchaDifficultyMode === 'auto'
          ? rawCaptchaDifficultyMode
          : undefined

      const fieldErrors: ProjectSettingsActionData['fieldErrors'] = {}

      if (name && name.length > 50) {
        fieldErrors.name = 'Project name must be 50 characters or less'
      }

      if (
        analyticsRetentionDays !== undefined &&
        analyticsRetentionDays !== '0' &&
        !isValidAnalyticsRetentionDays(analyticsRetentionDays)
      ) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Choose a valid analytics retention period' },
          { status: 400 },
        )
      }

      if (sessionReplayRetentionDays !== undefined) {
        const retention = Number(sessionReplayRetentionDays)
        if (![30, 90, 365, 1825].includes(retention)) {
          fieldErrors.sessionReplayRetentionDays =
            'Choose a valid session replay retention period'
        }
      }

      if (Object.keys(fieldErrors).length > 0) {
        return data<ProjectSettingsActionData>(
          { intent, fieldErrors },
          { status: 400 },
        )
      }

      const updateData: Record<string, unknown> = {}
      if (active !== null) updateData.active = active === 'true'
      if (name !== undefined) updateData.name = name
      if (isPublic !== undefined) updateData.public = isPublic
      if (isPasswordProtected !== undefined)
        updateData.isPasswordProtected = isPasswordProtected
      if (password !== undefined) updateData.password = password
      if (origins !== undefined)
        updateData.origins = origins
          ? origins.split(',').map((o) => o.trim())
          : null
      if (ipBlacklist !== undefined)
        updateData.ipBlacklist = ipBlacklist
          ? ipBlacklist.split(',').map((ip) => ip.trim())
          : null
      if (ipWhitelist !== undefined)
        updateData.ipWhitelist = ipWhitelist
          ? ipWhitelist
              .split(',')
              .map((ip) => ip.trim())
              .filter(Boolean)
          : null
      if (botsProtectionLevel !== undefined)
        updateData.botsProtectionLevel = botsProtectionLevel
      if (countryBlacklist !== undefined)
        updateData.countryBlacklist = countryBlacklist
          ? JSON.parse(countryBlacklist)
          : []
      if (websiteUrl !== undefined) updateData.websiteUrl = websiteUrl || null
      if (brandKeywords !== undefined)
        updateData.brandKeywords = brandKeywords
          ? brandKeywords
              .split(',')
              .map((k) => k.trim())
              .filter(Boolean)
          : null
      if (captchaDifficulty !== undefined)
        updateData.captchaDifficulty = Number(captchaDifficulty)
      if (captchaDifficultyMode !== undefined)
        updateData.captchaDifficultyMode = captchaDifficultyMode
      if (analyticsRetentionDays !== undefined)
        updateData.analyticsRetentionDays = Number(analyticsRetentionDays)
      if (sessionReplayRetentionDays !== undefined)
        updateData.sessionReplayRetentionDays = Number(
          sessionReplayRetentionDays,
        )

      const result = await serverFetch<Project>(request, `project/${id}`, {
        method: 'PUT',
        body: updateData,
      })

      if (id && active !== null) {
        const pending = handleTrackingSave(id, intent, result)
        if (pending) return pending
      }

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, project: result.data as Project },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'delete-project': {
      const result = await serverFetch(request, `project/${id}`, {
        method: 'DELETE',
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      if (id) invalidateManagedScript(id)
      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'delete-data': {
      // Unified analytics-data deletion: optional filters (dashboard format,
      // JSON-encoded), optional date range, and the event types to remove.
      const filters = formData.get('filters')?.toString() || '[]'
      const from = formData.get('from')?.toString() || undefined
      const to = formData.get('to')?.toString() || undefined
      const typesRaw = formData.get('types')?.toString()

      let types: string[] | undefined
      try {
        types = typesRaw ? (JSON.parse(typesRaw) as string[]) : undefined
      } catch {
        types = undefined
      }

      const result = await serverFetch(request, 'log/data-deletion', {
        method: 'POST',
        body: { pid: id, filters, from, to, types },
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'transfer-project': {
      const email = formData.get('email')?.toString() || ''

      if (!email || !email.includes('@')) {
        return data<ProjectSettingsActionData>(
          {
            intent,
            fieldErrors: {
              transferEmail: 'Please enter a valid email address',
            },
          },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, 'project/transfer', {
        method: 'POST',
        body: { projectId: id, email },
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'assign-organisation': {
      const organisationId = formData.get('organisationId')?.toString()

      const result = await serverFetch(request, `project/${id}/organisation`, {
        method: 'PATCH',
        body: { organisationId: organisationId || null },
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'regenerate-captcha-key': {
      const result = await serverFetch<{ captchaSecretKey: string }>(
        request,
        `project/secret-gen/${id}`,
        {
          method: 'POST',
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        {
          intent,
          success: true,
          project: {
            captchaSecretKey: result.data?.captchaSecretKey,
          } as Project,
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'get-subscribers': {
      const offset = Number(formData.get('offset') || 0)
      const limit = Number(formData.get('limit') || 10)

      const result = await serverFetch<{
        subscribers: Subscriber[]
        count: number
      }>(request, `project/${id}/subscribers?offset=${offset}&limit=${limit}`)

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        {
          intent,
          success: true,
          subscribers: result.data?.subscribers,
          subscribersCount: result.data?.count,
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'add-subscriber': {
      const email = formData.get('email')?.toString()
      const reportFrequency = formData.get('reportFrequency')?.toString()

      if (!email) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Email is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch<Subscriber>(
        request,
        `project/${id}/subscribers`,
        {
          method: 'POST',
          body: { email, reportFrequency },
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, subscriber: result.data as Subscriber },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'update-subscriber': {
      const subscriberId = formData.get('subscriberId')?.toString()
      const reportFrequency = formData.get('reportFrequency')?.toString()

      if (!subscriberId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Subscriber ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch<Subscriber>(
        request,
        `project/${id}/subscribers/${subscriberId}`,
        {
          method: 'PUT',
          body: { reportFrequency },
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, subscriber: result.data as Subscriber },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'remove-subscriber': {
      const subscriberId = formData.get('subscriberId')?.toString()

      if (!subscriberId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Subscriber ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch(
        request,
        `project/${id}/subscribers/${subscriberId}`,
        {
          method: 'DELETE',
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'share-project': {
      const email = formData.get('email')?.toString()
      const role = formData.get('role')?.toString()

      if (!email) {
        return data<ProjectSettingsActionData>(
          { intent, fieldErrors: { email: 'Email is required' } },
          { status: 400 },
        )
      }

      const result = await serverFetch<Pick<Project, 'id' | 'share'>>(
        request,
        `project/${id}/share`,
        {
          method: 'POST',
          body: { email, role },
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, share: result.data?.share },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'delete-share-user': {
      const shareId = formData.get('shareId')?.toString()

      if (!shareId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Share ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `project/${id}/${shareId}`, {
        method: 'DELETE',
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, shareId },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'change-share-role': {
      const shareId = formData.get('shareId')?.toString()
      const role = formData.get('role')?.toString()

      if (!shareId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Share ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `project/share/${shareId}`, {
        method: 'PUT',
        body: { role },
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, shareId, role },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'get-revenue-status': {
      const result = await serverFetch<RevenueStatus>(
        request,
        `project/${id}/revenue/status`,
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, revenueStatus: result.data as RevenueStatus },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'connect-revenue': {
      const provider = formData.get('provider')?.toString()
      const apiKey = formData.get('apiKey')?.toString()
      const currency = formData.get('currency')?.toString() || 'USD'

      if (!provider || !apiKey) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Provider and API key are required' },
          { status: 400 },
        )
      }

      const result = await serverFetch(
        request,
        `project/${id}/revenue/connect`,
        {
          method: 'POST',
          body: { provider, apiKey, currency },
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'disconnect-revenue': {
      const result = await serverFetch(
        request,
        `project/${id}/revenue/disconnect`,
        {
          method: 'DELETE',
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'update-revenue-currency': {
      const currency = formData.get('currency')?.toString()
      const revenueCurrencyRequestId = formData.get('requestId')?.toString()

      if (!currency) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Currency is required', revenueCurrencyRequestId },
          { status: 400 },
        )
      }

      const result = await serverFetch(
        request,
        `project/${id}/revenue/currency`,
        {
          method: 'POST',
          body: { currency },
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          {
            intent,
            error: result.error as string,
            revenueCurrencyRequestId,
          },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, revenueCurrencyRequestId },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    // Google Search Console
    case 'gsc-connect': {
      const result = await serverFetch<{ url: string }>(
        request,
        `v1/project/gsc/${id}/connect`,
        {
          method: 'POST',
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, gscAuthUrl: result.data?.url },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'gsc-status': {
      const result = await serverFetch<GscStatus>(
        request,
        `v1/project/gsc/${id}/status`,
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, gscStatus: result.data as GscStatus },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'gsc-properties': {
      const result = await serverFetch<GscProperty[]>(
        request,
        `v1/project/gsc/${id}/properties`,
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, gscProperties: result.data as GscProperty[] },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'gsc-set-property': {
      const propertyUri = formData.get('propertyUri')?.toString()

      if (!propertyUri) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Property URI is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch(
        request,
        `v1/project/gsc/${id}/property`,
        {
          method: 'POST',
          body: { propertyUri },
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'gsc-disconnect': {
      const result = await serverFetch(
        request,
        `v1/project/gsc/${id}/disconnect`,
        {
          method: 'DELETE',
        },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'list-data-imports': {
      const result = await serverFetch<DataImport[]>(
        request,
        `data-import/${id}`,
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        {
          intent,
          success: true,
          dataImports: (result.data as DataImport[]) || [],
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'upload-data-import': {
      const file = formData.get('file') as File
      const provider = formData.get('provider')?.toString()

      if (!file || !provider) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'File and provider are required' },
          { status: 400 },
        )
      }

      const proxyForm = new FormData()
      proxyForm.append('file', file, file.name)
      proxyForm.append('provider', provider)

      const result = await serverFetch(request, `data-import/${id}/upload`, {
        method: 'POST',
        body: proxyForm,
        timeoutMs: 240000,
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: result.status },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, dataImport: result.data },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'delete-data-import': {
      const importId = formData.get('importId')?.toString()

      if (!importId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Import ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch(
        request,
        `data-import/${id}/${importId}`,
        { method: 'DELETE' },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'ga4-connect': {
      const result = await serverFetch<{ url: string }>(
        request,
        `data-import/${id}/ga4/connect`,
        { method: 'POST' },
      )

      if (result.error || !result.data?.url) {
        return data<ProjectSettingsActionData>(
          { intent, error: (result.error as string) || 'Failed to connect' },
          { status: result.status || 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, ga4AuthUrl: result.data.url },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'ga4-properties': {
      const result = await serverFetch<
        { propertyId: string; displayName: string }[]
      >(request, `data-import/${id}/ga4/properties`)

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: result.status || 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        {
          intent,
          success: true,
          ga4Properties:
            (result.data as { propertyId: string; displayName: string }[]) ||
            [],
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'ga4-start-import': {
      const propertyId = formData.get('propertyId')?.toString()

      if (!propertyId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Property ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `data-import/${id}/ga4/start`, {
        method: 'POST',
        body: { propertyId },
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: result.status || 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true, dataImport: result.data },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'list-proxy-domains': {
      const result = await serverFetch<{
        domains: ProxyDomain[]
        cloudflareSetupAvailable?: boolean
      }>(request, `project/${id}/proxy-domains`)

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: result.status || 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        {
          intent,
          success: true,
          proxyDomains: (result.data?.domains as ProxyDomain[]) || [],
          cloudflareSetupAvailable: !!result.data?.cloudflareSetupAvailable,
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'configure-proxy-cloudflare': {
      const proxyDomainId = formData.get('id')?.toString()
      if (!proxyDomainId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Proxy domain ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch<{ url: string }>(
        request,
        `project/${id}/proxy-domains/${encodeURIComponent(proxyDomainId)}/cloudflare`,
        { method: 'POST' },
      )

      const headers = createHeadersWithCookies(result.cookies)
      headers.set('Cache-Control', 'no-store')

      return data<ProjectSettingsActionData>(
        {
          intent,
          error: result.error as string | undefined,
          cloudflareSetupUrl: result.data?.url,
        },
        {
          status: result.error ? result.status || 400 : 200,
          headers,
        },
      )
    }

    case 'add-proxy-domain': {
      const hostname = formData.get('hostname')?.toString()

      if (!hostname) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Hostname is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch<{
        domain: ProxyDomain
        blockedKeywordWarning?: boolean
      }>(request, `project/${id}/proxy-domains`, {
        method: 'POST',
        body: { hostname },
      })

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: result.status || 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        {
          intent,
          success: true,
          proxyDomain: result.data?.domain,
          proxyDomainKeywordWarning: !!result.data?.blockedKeywordWarning,
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'delete-proxy-domain': {
      const proxyDomainId = formData.get('id')?.toString()

      if (!proxyDomainId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Proxy domain ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch(
        request,
        `project/${id}/proxy-domains/${proxyDomainId}`,
        { method: 'DELETE' },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: result.status || 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'verify-proxy-domain': {
      const proxyDomainId = formData.get('id')?.toString()

      if (!proxyDomainId) {
        return data<ProjectSettingsActionData>(
          { intent, error: 'Proxy domain ID is required' },
          { status: 400 },
        )
      }

      const result = await serverFetch<{ domain: ProxyDomain }>(
        request,
        `project/${id}/proxy-domains/${proxyDomainId}/verify`,
        { method: 'POST' },
      )

      if (result.error) {
        return data<ProjectSettingsActionData>(
          { intent, error: result.error as string },
          { status: result.status || 400 },
        )
      }

      return data<ProjectSettingsActionData>(
        {
          intent,
          success: true,
          proxyDomain: result.data?.domain,
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    default:
      return data<ProjectSettingsActionData>(
        { error: 'Unknown action' },
        { status: 400 },
      )
  }
}

export default function Index() {
  const { id } = useParams()
  return <ProjectSettings key={id} />
}
