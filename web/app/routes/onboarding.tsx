import { useTranslation } from 'react-i18next'
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router'
import { data, redirect } from 'react-router'
import { SitemapFunction } from 'remix-sitemap'

import { getAuthenticatedUser, serverFetch } from '~/api/api.server'
import { getInstance } from '~/i18next.server'
import { getOgImageUrl } from '~/lib/constants'
import { DEFAULT_METAINFO, Metainfo } from '~/lib/models/Metainfo'
import { Project } from '~/lib/models/Project'
import { User } from '~/lib/models/User'
import Onboarding from '~/pages/Onboarding'
import {
  clearOnboardingSiteCookie,
  readOnboardingSite,
} from '~/utils/onboardingSite.server'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'
import {
  redirectIfNotAuthenticated,
  createHeadersWithCookies,
} from '~/utils/session.server'
import { isValidHttpUrl } from '~/utils/url'

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export const meta: MetaFunction = () => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')

  return [
    ...getTitle(t('onboarding.welcome')),
    ...getDescription(t('description.onboarding')),
    ...getPreviewImage(
      getOgImageUrl(t('onboarding.welcome'), t('description.onboarding')),
    ),
  ]
}

export interface OnboardingLoaderData {
  project: Project | null
  deviceInfo: {
    browser: string | null
    os: string | null
  }
  metainfo: Metainfo
  onboardingStep: string | null
  /**
   * The website typed on the landing hero (hero signup experiment), carried
   * here in a cookie so the "create your first project" step is already filled
   * in - nobody gets asked for their site twice.
   */
  prefill: { name: string; websiteUrl: string } | null
}

export async function loader({ request }: LoaderFunctionArgs) {
  redirectIfNotAuthenticated(request)

  const userAgent = request.headers.get('user-agent')
  let deviceInfo: { browser: string | null; os: string | null } = {
    browser: 'Chrome',
    os: 'Windows',
  }

  if (userAgent) {
    const { UAParser } = await import('@ua-parser-js/pro-business')
    const parser = new UAParser(userAgent)

    deviceInfo = {
      browser: parser.getBrowser().name || null,
      os: parser.getOS().name || null,
    }
  }

  const heroSite = readOnboardingSite(request)
  const prefill = heroSite
    ? { name: heroSite, websiteUrl: `https://${heroSite}` }
    : null

  const authResult = await getAuthenticatedUser(request)
  const user = authResult?.user
  const cookies: string[] = authResult?.cookies || []

  const metainfoResult = await serverFetch<Metainfo>(request, 'user/metainfo', {
    skipAuth: true,
  })
  const metainfo = metainfoResult.data ?? DEFAULT_METAINFO
  const allCookies = [...cookies, ...metainfoResult.cookies]

  if (user?.user?.hasCompletedOnboarding) {
    if (allCookies.length > 0) {
      return redirect('/dashboard', {
        headers: createHeadersWithCookies(allCookies),
      })
    }

    return redirect('/dashboard')
  }

  const rawOnboardingStep = user?.user?.onboardingStep as string | undefined
  // Migrate users who were on removed steps
  const onboardingStep =
    rawOnboardingStep === 'select_plan'
      ? 'create_project'
      : rawOnboardingStep === 'verify_email'
        ? 'setup_tracking'
        : rawOnboardingStep

  if (
    onboardingStep === 'setup_tracking' ||
    onboardingStep === 'waiting_for_events'
  ) {
    const projectsResult = await serverFetch<{
      results: Project[]
      total: number
    }>(request, '/project?take=1&skip=0')

    const project = projectsResult.data?.results?.[0] || null
    const finalCookies = [...allCookies, ...projectsResult.cookies]

    const loaderData: OnboardingLoaderData = {
      project,
      deviceInfo,
      metainfo,
      onboardingStep: onboardingStep ?? null,
      prefill,
    }

    if (finalCookies.length > 0) {
      return data(loaderData, {
        headers: createHeadersWithCookies(finalCookies),
      })
    }

    return loaderData
  }

  if (allCookies.length > 0) {
    return data(
      {
        project: null,
        deviceInfo,
        metainfo,
        onboardingStep: onboardingStep ?? null,
        prefill,
      } as OnboardingLoaderData,
      {
        headers: createHeadersWithCookies(allCookies),
      },
    )
  }

  return {
    project: null,
    deviceInfo,
    metainfo,
    onboardingStep: onboardingStep ?? null,
    prefill,
  } as OnboardingLoaderData
}

export interface OnboardingActionData {
  success?: boolean
  intent?: string
  error?: string
  fieldErrors?: {
    name?: string
    websiteUrl?: string
  }
  project?: Project
  user?: User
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
      const timezone = formData.get('timezone')?.toString()
      const fieldErrors: OnboardingActionData['fieldErrors'] = {}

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
        return data<OnboardingActionData>(
          { intent, fieldErrors },
          { status: 400 },
        )
      }

      const body: {
        name: string
        websiteUrl?: string
      } = {
        name: trimmedName,
      }
      if (websiteUrl) body.websiteUrl = websiteUrl

      let updatedUser: User | undefined
      const responseCookies: string[] = []

      if (timezone) {
        const authResult = await getAuthenticatedUser(request)
        const authenticatedUser = authResult?.user.user

        responseCookies.push(...(authResult?.cookies || []))

        if (!authenticatedUser?.email) {
          return data<OnboardingActionData>(
            { intent, error: t('apiNotifications.timezoneUpdateFailed') },
            { status: 400 },
          )
        }

        if (authenticatedUser.timezone !== timezone) {
          const userResult = await serverFetch<User>(request, 'user', {
            method: 'PUT',
            body: {
              email: authenticatedUser.email,
              timezone,
            },
          })

          if (userResult.error) {
            return data<OnboardingActionData>(
              { intent, error: userResult.error as string },
              { status: 400 },
            )
          }

          updatedUser = userResult.data as User
          responseCookies.push(...userResult.cookies)
        }
      }

      const result = await serverFetch<Project>(request, 'project', {
        method: 'POST',
        body,
      })

      if (result.error) {
        return data<OnboardingActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      responseCookies.push(...result.cookies)
      // The hero handoff has served its purpose now that the project exists.
      responseCookies.push(clearOnboardingSiteCookie())

      return data<OnboardingActionData>(
        {
          intent,
          success: true,
          project: result.data as Project,
          user: updatedUser,
        },
        { headers: createHeadersWithCookies(responseCookies) },
      )
    }

    case 'update-step': {
      const step = formData.get('step')?.toString() || ''

      const result = await serverFetch<User>(request, 'user/onboarding/step', {
        method: 'POST',
        body: { step },
      })

      if (result.error) {
        return data<OnboardingActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OnboardingActionData>(
        { intent, success: true, user: result.data as User },
        { headers: createHeadersWithCookies(result.cookies) },
      )
    }

    case 'complete-onboarding': {
      const result = await serverFetch<User>(
        request,
        'user/onboarding/complete',
        {
          method: 'POST',
        },
      )

      if (result.error) {
        return data<OnboardingActionData>(
          { intent, error: result.error as string },
          { status: 400 },
        )
      }

      return data<OnboardingActionData>(
        { intent, success: true, user: result.data as User },
        {
          headers: createHeadersWithCookies([
            ...result.cookies,
            clearOnboardingSiteCookie(),
          ]),
        },
      )
    }

    default:
      return data<OnboardingActionData>(
        { error: t('apiNotifications.unknownAction') },
        { status: 400 },
      )
  }
}

export default function OnboardingRoute() {
  return <Onboarding />
}
