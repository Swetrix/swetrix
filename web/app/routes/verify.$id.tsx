import { useTranslation } from 'react-i18next'
import type { LoaderFunctionArgs, MetaFunction } from 'react-router'
import { redirect, useLoaderData } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import { serverFetch } from '~/api/api.server'
import { getInstance } from '~/i18next.server'
import { getOgImageUrl, isSelfhosted } from '~/lib/constants'
import StatusPage from '~/ui/StatusPage'
import routes from '~/utils/routes'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'

export const meta: MetaFunction = () => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')

  return [
    ...getTitle(t('titles.verification')),
    ...getDescription(t('description.default')),
    ...getPreviewImage(
      getOgImageUrl(t('titles.verification'), t('description.default')),
    ),
  ]
}

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export interface VerifyEmailLoaderData {
  success: boolean
  error?: string
}

export async function loader({
  context,
  request,
  params,
}: LoaderFunctionArgs): Promise<VerifyEmailLoaderData | Response> {
  const { t } = getInstance(context)
  if (isSelfhosted) {
    return redirect('/login', 302)
  }

  const { id } = params

  if (!id) {
    return { success: false, error: t('auth.verification.invalidLink') }
  }

  const result = await serverFetch(request, `v1/auth/verify-email/${id}`, {
    skipAuth: true,
  })

  if (result.error) {
    const errorMessage =
      typeof result.error === 'string'
        ? result.error
        : t('auth.verification.failed')
    return { success: false, error: errorMessage }
  }

  return { success: true }
}

export default function VerifyEmailRoute() {
  const { t } = useTranslation('common')
  const data = useLoaderData<VerifyEmailLoaderData>()

  if (data.error) {
    return (
      <StatusPage
        type='error'
        title={data.error}
        actions={[
          { label: t('common.dashboard'), to: routes.dashboard, primary: true },
          { label: t('footer.support'), to: routes.contact },
        ]}
      />
    )
  }

  return (
    <StatusPage
      type='success'
      title={t('auth.verification.success')}
      actions={[
        {
          label: t('auth.verification.continueToOnboarding'),
          to: routes.onboarding,
          primary: true,
        },
      ]}
    />
  )
}
