import { useTranslation } from 'react-i18next'
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router'
import { data, redirect } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import { getAuthenticatedUser, serverFetch } from '~/api/api.server'
import { getInstance } from '~/i18next.server'
import { getOgImageUrl, isSelfhosted } from '~/lib/constants'
import type { DashboardProject, Project } from '~/lib/models/Project'
import Dashboard from '~/pages/Dashboard'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'
import {
  redirectIfNotAuthenticated,
  createHeadersWithCookies,
} from '~/utils/session.server'
import { isValidHttpUrl } from '~/utils/url'

export const meta: MetaFunction = () => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')

  return [
    ...getTitle(t('titles.dashboard')),
    ...getDescription(t('description.default')),
    ...getPreviewImage(
      getOgImageUrl(t('titles.dashboard'), t('description.default')),
    ),
  ]
}

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export interface DashboardLoaderData {
  viewMode: 'grid' | 'list'
  organisationsRequiringTwoFactor: string[]
  manageableOrganisations: { id: string; name: string }[]
  projects: {
    results: DashboardProject[]
    total: number
    page_total: number
  } | null
}

export interface DashboardActionData {
  success?: boolean
  intent?: string
  error?: string
  fieldErrors?: {
    name?: string
    websiteUrl?: string
  }
  project?: Project
  isPinned?: boolean
}

export async function action({ context, request }: ActionFunctionArgs) {
  const { t } = getInstance(context)
  redirectIfNotAuthenticated(request)

  const formData = await request.formData()
  const intent = formData.get('intent')?.toString()

  switch (intent) {
    case 'create-project': {
      const name = formData.get('name')?.toString() || ''
      const trimmedName = name.trim()
      const websiteUrl = formData.get('websiteUrl')?.toString().trim()
      const organisationId = formData.get('organisationId')?.toString()
      const fieldErrors: DashboardActionData['fieldErrors'] = {}

      if (!trimmedName) {
        fieldErrors.name = t('project.settings.noNameError')
      }

      if (trimmedName.length > 50) {
        fieldErrors.name = t('project.settings.pxCharsError', { amount: 50 })
      }

      if (websiteUrl && !isValidHttpUrl(websiteUrl)) {
        fieldErrors.websiteUrl = t('project.settings.invalidUrl')
      }

      if (fieldErrors.name || fieldErrors.websiteUrl) {
        return data<DashboardActionData>(
          { intent, fieldErrors },
          { status: 400 },
        )
      }

      const body: {
        name: string
        websiteUrl?: string
        organisationId?: string
      } = {
        name: trimmedName,
      }
      if (websiteUrl) body.websiteUrl = websiteUrl
      if (organisationId) body.organisationId = organisationId

      const result = await serverFetch<Project>(request, 'project', {
        method: 'POST',
        body,
      })

      if (result.error) {
        return data<DashboardActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<DashboardActionData>(
        { intent, success: true, project: result.data as Project },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'pin-project': {
      const projectId = formData.get('projectId')?.toString()

      if (!projectId) {
        return data<DashboardActionData>(
          { intent, error: t('apiNotifications.projectIdRequired') },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `project/${projectId}/pin`, {
        method: 'POST',
      })

      if (result.error) {
        return data<DashboardActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<DashboardActionData>(
        { intent, success: true, isPinned: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'unpin-project': {
      const projectId = formData.get('projectId')?.toString()

      if (!projectId) {
        return data<DashboardActionData>(
          { intent, error: t('apiNotifications.projectIdRequired') },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `project/${projectId}/pin`, {
        method: 'DELETE',
      })

      if (result.error) {
        return data<DashboardActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<DashboardActionData>(
        { intent, success: true, isPinned: false },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'accept-project-share': {
      const shareId = formData.get('shareId')?.toString()

      if (!shareId) {
        return data<DashboardActionData>(
          { intent, error: t('apiNotifications.shareIdRequired') },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `user/share/${shareId}`, {
        method: 'GET',
      })

      if (result.error) {
        return data<DashboardActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<DashboardActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    default:
      return data<DashboardActionData>(
        { error: t('apiNotifications.unknownAction') },
        { status: 400 },
      )
  }
}

export async function loader({ request }: LoaderFunctionArgs) {
  redirectIfNotAuthenticated(request)

  const authResult = await getAuthenticatedUser(request)
  const authCookies = authResult?.cookies || []

  const user = authResult?.user?.user
  if (user && !user.hasCompletedOnboarding) {
    if (authCookies.length > 0) {
      return redirect('/onboarding', {
        headers: createHeadersWithCookies(authCookies),
      })
    }
    return redirect('/onboarding')
  }

  const confirmedMemberships =
    user?.organisationMemberships?.filter(
      (membership) => membership.confirmed,
    ) || []
  if (
    !isSelfhosted &&
    user?.planCode === 'none' &&
    !user?.dashboardBlockReason &&
    !user?.registeredViaInvitation &&
    confirmedMemberships.length === 0
  ) {
    if (authCookies.length > 0) {
      return redirect('/subscribe', {
        headers: createHeadersWithCookies(authCookies),
      })
    }
    return redirect('/subscribe')
  }

  const url = new URL(request.url)
  const page = parseInt(url.searchParams.get('page') || '1', 10)
  const pageSize = parseInt(url.searchParams.get('pageSize') || '12', 10)
  const search = url.searchParams.get('search') || ''
  const period = url.searchParams.get('period') || '7d'
  const sort = url.searchParams.get('sort') || 'alpha_asc'

  const skip = (page - 1) * pageSize

  const cookieHeader = request.headers.get('Cookie')
  const viewMode =
    (cookieHeader?.match(/(?<=dashboard_view=)[^;]*/)?.[0] as
      | 'grid'
      | 'list') || 'grid'

  const projectsResult = await serverFetch<
    NonNullable<DashboardLoaderData['projects']>
  >(
    request,
    `/project?take=${pageSize}&skip=${skip}&search=${search}&period=${period}&sort=${sort}`,
  )

  const organisationsRequiringTwoFactor = new Set<string>()
  const manageableOrganisations: DashboardLoaderData['manageableOrganisations'] =
    []
  for (const { organisation, role } of confirmedMemberships) {
    if (
      organisation.requireTwoFactorAuthentication &&
      !user?.isTwoFactorAuthenticationEnabled
    ) {
      organisationsRequiringTwoFactor.add(organisation.name)
    } else if (role === 'admin' || role === 'owner') {
      manageableOrganisations.push({
        id: organisation.id,
        name: organisation.name,
      })
    }
  }
  for (const project of projectsResult.data?.results || []) {
    if (project.isTwoFactorAuthenticationRequired) {
      organisationsRequiringTwoFactor.add(project.organisationName)
    }
  }

  const loaderData: DashboardLoaderData = {
    viewMode,
    manageableOrganisations,
    organisationsRequiringTwoFactor: Array.from(
      organisationsRequiringTwoFactor,
    ),
    projects: projectsResult.data,
  }

  const allCookies = [...authCookies, ...projectsResult.cookies]

  if (allCookies.length > 0) {
    return data(loaderData, {
      headers: createHeadersWithCookies(allCookies),
    })
  }

  return loaderData
}

export default function DashboardPage() {
  return <Dashboard />
}
