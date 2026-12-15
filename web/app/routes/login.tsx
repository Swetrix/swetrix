import { useTranslation } from 'react-i18next'
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router'
import { redirect, data, useLoaderData } from 'react-router'

import {
  getAuthenticatedUser,
  getOidcOnlyAuth,
  loginUser,
  serverFetch,
} from '~/api/api.server'
import { getInstance } from '~/i18next.server'
import { getOgImageUrl } from '~/lib/constants'
import Signin from '~/pages/Auth/Signin'
import { decidePostAuthRedirect } from '~/utils/auth'
import { isLastAuthMethod } from '~/utils/authMethod'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'
import {
  createHeadersWithCookies,
  createAuthCookies,
  createLastAuthMethodCookie,
} from '~/utils/session.server'

export const meta: MetaFunction = () => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')

  return [
    ...getTitle(t('titles.signin')),
    ...getDescription(t('description.login')),
    ...getPreviewImage(
      getOgImageUrl(t('titles.signin'), t('description.login')),
    ),
  ]
}

export const headers: HeadersFunction = ({ parentHeaders }) => {
  parentHeaders.set('X-Frame-Options', 'DENY')
  return parentHeaders
}

export async function loader({ request }: LoaderFunctionArgs) {
  const authResult = await getAuthenticatedUser(request)

  if (authResult) {
    return redirect(decidePostAuthRedirect(authResult.user.user))
  }

  return { oidcOnlyAuth: await getOidcOnlyAuth(request) }
}

export interface LoginActionData {
  error?: string | string[]
  requires2FA?: boolean
  twoFASuccess?: boolean
  fieldErrors?: {
    email?: string
    password?: string
    twoFACode?: string
  }
  timestamp?: number
}

export async function action({ context, request }: ActionFunctionArgs) {
  const { t } = getInstance(context)
  const formData = await request.formData()
  const intent = formData.get('intent')?.toString()

  // Handle 2FA submission
  if (intent === 'submit-2fa') {
    const twoFactorAuthenticationCode =
      formData.get('twoFACode')?.toString() || ''
    const dontRemember = formData.get('dontRemember') === 'true'
    const authMethod = formData.get('authMethod')?.toString()

    if (
      !twoFactorAuthenticationCode ||
      !/^[a-zA-Z0-9]{6,30}$/.test(twoFactorAuthenticationCode)
    ) {
      return data<LoginActionData>(
        {
          fieldErrors: {
            twoFACode: t('auth.signin.invalidCode'),
          },
          timestamp: Date.now(),
        },
        { status: 400 },
      )
    }

    const result = await serverFetch<{
      accessToken: string
      refreshToken: string
      user: {
        hasCompletedOnboarding: boolean
        planCode?: string
        registeredViaInvitation?: boolean
      }
    }>(request, '2fa/authenticate', {
      method: 'POST',
      body: { twoFactorAuthenticationCode },
    })

    if (result.error) {
      return data<LoginActionData>(
        {
          fieldErrors: { twoFACode: t('profileSettings.invalid2fa') },
          timestamp: Date.now(),
        },
        { status: 400 },
      )
    }

    const { accessToken, refreshToken, user } = result.data!
    const cookies = createAuthCookies(
      { accessToken, refreshToken },
      !dontRemember,
    )

    if (isLastAuthMethod(authMethod)) {
      cookies.push(createLastAuthMethodCookie(authMethod, !dontRemember))
    }

    return redirect(user ? decidePostAuthRedirect(user) : '/dashboard', {
      headers: createHeadersWithCookies(cookies),
    })
  }

  // Handle regular login
  const email = formData.get('email')?.toString() || ''
  const password = formData.get('password')?.toString() || ''
  const dontRemember = formData.get('dontRemember') === 'true'

  const fieldErrors: LoginActionData['fieldErrors'] = {}

  if (!email || !email.includes('@')) {
    fieldErrors.email = t('auth.common.badEmailError')
  }

  if (!password || password.length < 8) {
    fieldErrors.password = t('auth.common.xCharsError', { amount: 8 })
  }

  if (fieldErrors.email || fieldErrors.password) {
    return data({ fieldErrors, timestamp: Date.now() }, { status: 400 })
  }

  const result = await loginUser(request, { email, password }, !dontRemember)

  if (!result.success) {
    return data({ error: result.error, timestamp: Date.now() }, { status: 400 })
  }

  if (result.requires2FA) {
    return data(
      { requires2FA: true },
      {
        status: 200,
        headers: createHeadersWithCookies(result.cookies),
      },
    )
  }

  return redirect(
    result.data?.user ? decidePostAuthRedirect(result.data.user) : '/dashboard',
    {
      headers: createHeadersWithCookies([
        ...result.cookies,
        createLastAuthMethodCookie('email', !dontRemember),
      ]),
    },
  )
}

export default function SigninRoute() {
  const { oidcOnlyAuth } = useLoaderData<typeof loader>()
  return <Signin oidcOnlyAuth={oidcOnlyAuth} />
}
