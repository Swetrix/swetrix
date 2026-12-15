import { useTranslation } from 'react-i18next'
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router'
import { data, redirect } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import { serverFetch } from '~/api/api.server'
import { getInstance } from '~/i18next.server'
import { getOgImageUrl, isSelfhosted } from '~/lib/constants'
import { DetailedOrganisation } from '~/lib/models/Organisation'
import OrganisationSettings from '~/pages/Organisations/Settings'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'
import {
  redirectIfNotAuthenticated,
  createHeadersWithCookies,
} from '~/utils/session.server'

export const meta: MetaFunction<typeof loader> = ({ loaderData: data }) => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')
  const orgName = data?.organisation?.name || t('project.settings.organisation')
  const title = `${t('project.settings.settings')} ${orgName}`

  return [
    ...getTitle(title),
    ...getDescription(t('description.default')),
    ...getPreviewImage(getOgImageUrl(title, t('description.default'))),
  ]
}

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export interface OrganisationLoaderData {
  organisation: DetailedOrganisation | null
  error?: string
  twoFactorRequiredBy?: string
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  if (isSelfhosted) {
    return redirect('/login', 302)
  }

  redirectIfNotAuthenticated(request)

  const { id } = params

  const result = await serverFetch<DetailedOrganisation>(
    request,
    `organisation/${id}`,
  )

  if (result.error) {
    return data<OrganisationLoaderData>(
      {
        organisation: null,
        error: result.error as string,
        twoFactorRequiredBy: result.twoFactorRequiredBy,
      },
      {
        status: result.status,
        headers: createHeadersWithCookies(result.cookies),
      },
    )
  }

  return data<OrganisationLoaderData>(
    { organisation: result.data },
    { headers: createHeadersWithCookies(result.cookies) },
  )
}

interface AvailableProject {
  id: string
  name: string
  uiHidden?: boolean
}

interface AvailableProjectsResponse {
  results: AvailableProject[]
  total: number
}

export interface OrganisationSettingsActionData {
  success?: boolean
  intent?: string
  error?: string
  fieldErrors?: {
    name?: string
    email?: string
  }
  organisation?: DetailedOrganisation
  availableProjects?: AvailableProjectsResponse
  memberId?: string
  projectId?: string
  role?: string
}

export async function action({ context, request, params }: ActionFunctionArgs) {
  const { t } = getInstance(context)
  if (isSelfhosted) {
    return redirect('/login', 302)
  }

  redirectIfNotAuthenticated(request)

  const { id } = params
  const formData = await request.formData()
  const intent = formData.get('intent')?.toString()

  switch (intent) {
    case 'update-two-factor-requirement': {
      const required = formData.get('required')
      if (required !== 'true' && required !== 'false') {
        return data<OrganisationSettingsActionData>(
          { intent, error: t('apiNotifications.invalid2FASetting') },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `organisation/${id}`, {
        method: 'PATCH',
        body: { requireTwoFactorAuthentication: required === 'true' },
      })

      return data<OrganisationSettingsActionData>(
        result.error
          ? { intent, error: String(result.error) }
          : { intent, success: true },
        {
          status: result.status,
          headers: createHeadersWithCookies(result.cookies),
        },
      )
    }

    case 'update-organisation': {
      const name = formData.get('name')?.toString() || ''

      if (!name.trim()) {
        return data<OrganisationSettingsActionData>(
          { intent, fieldErrors: { name: t('organisations.nameRequired') } },
          { status: 400 },
        )
      }

      if (name.length > 50) {
        return data<OrganisationSettingsActionData>(
          {
            intent,
            fieldErrors: {
              name: t('organisations.nameTooLong', { max: 50 }),
            },
          },
          { status: 400 },
        )
      }

      const result = await serverFetch<DetailedOrganisation>(
        request,
        `organisation/${id}`,
        {
          method: 'PATCH',
          body: { name: name.trim() },
        },
      )

      if (result.error) {
        return data<OrganisationSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OrganisationSettingsActionData>(
        {
          intent,
          success: true,
          organisation: result.data as DetailedOrganisation,
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'delete-organisation': {
      const result = await serverFetch(request, `organisation/${id}`, {
        method: 'DELETE',
      })

      if (result.error) {
        return data<OrganisationSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OrganisationSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'invite-member': {
      const email = formData.get('email')?.toString() || ''
      const role = formData.get('role')?.toString() || 'viewer'

      if (!email || !email.includes('@')) {
        return data<OrganisationSettingsActionData>(
          {
            intent,
            fieldErrors: { email: t('auth.common.badEmailError') },
          },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `organisation/${id}/invite`, {
        method: 'POST',
        body: { email, role },
      })

      if (result.error) {
        return data<OrganisationSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OrganisationSettingsActionData>(
        { intent, success: true },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'remove-member': {
      const memberId = formData.get('memberId')?.toString()

      const result = await serverFetch(
        request,
        `organisation/member/${memberId}`,
        {
          method: 'DELETE',
        },
      )

      if (result.error) {
        return data<OrganisationSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OrganisationSettingsActionData>(
        { intent, success: true, memberId },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'update-member-role': {
      const memberId = formData.get('memberId')?.toString()
      const role = formData.get('role')?.toString()

      const result = await serverFetch(
        request,
        `organisation/member/${memberId}`,
        {
          method: 'PATCH',
          body: { role },
        },
      )

      if (result.error) {
        return data<OrganisationSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OrganisationSettingsActionData>(
        { intent, success: true, memberId, role },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'add-project': {
      const projectId = formData.get('projectId')?.toString()

      if (!projectId) {
        return data<OrganisationSettingsActionData>(
          { intent, error: t('apiNotifications.projectIdRequired') },
          { status: 400 },
        )
      }

      const result = await serverFetch(request, `project/organisation/${id}`, {
        method: 'POST',
        body: { projectId },
      })

      if (result.error) {
        return data<OrganisationSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OrganisationSettingsActionData>(
        { intent, success: true, projectId },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'remove-project': {
      const projectId = formData.get('projectId')?.toString()

      if (!projectId) {
        return data<OrganisationSettingsActionData>(
          { intent, error: t('apiNotifications.projectIdRequired') },
          { status: 400 },
        )
      }

      const result = await serverFetch(
        request,
        `project/organisation/${id}/${projectId}`,
        {
          method: 'DELETE',
        },
      )

      if (result.error) {
        return data<OrganisationSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OrganisationSettingsActionData>(
        { intent, success: true, projectId },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'get-available-projects': {
      const take = parseInt(formData.get('take')?.toString() || '5', 10)
      const skip = parseInt(formData.get('skip')?.toString() || '0', 10)
      const search = formData.get('search')?.toString() || ''

      const result = await serverFetch<AvailableProjectsResponse>(
        request,
        `project/available-for-organisation?take=${take}&skip=${skip}&search=${encodeURIComponent(search)}`,
      )

      if (result.error) {
        return data<OrganisationSettingsActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OrganisationSettingsActionData>(
        {
          intent,
          success: true,
          availableProjects: result.data as AvailableProjectsResponse,
        },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    default:
      return data<OrganisationSettingsActionData>(
        { error: t('apiNotifications.unknownAction') },
        { status: 400 },
      )
  }
}

export default function Index() {
  return <OrganisationSettings />
}
