import { useTranslation } from 'react-i18next'
import type { LoaderFunctionArgs } from 'react-router'
import { redirect, useLoaderData } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import { serverFetch } from '~/api/api.server'
import { getInstance } from '~/i18next.server'
import { isSelfhosted } from '~/lib/constants'
import StatusPage from '~/ui/StatusPage'
import routes from '~/utils/routes'
import { createNoIndexMeta } from '~/utils/seo'

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export const meta = createNoIndexMeta('titles.unsubscribe')

export interface UnsubscribeLoaderData {
  success: boolean
  error?: string
}

export async function loader({
  context,
  request,
  params,
}: LoaderFunctionArgs): Promise<UnsubscribeLoaderData | Response> {
  const { t } = getInstance(context)
  if (isSelfhosted) {
    return redirect('/login', 302)
  }

  const { token } = params

  if (!token) {
    return { success: false, error: t('apiNotifications.invalidToken') }
  }

  const result = await serverFetch(request, `project/unsubscribe/${token}`, {
    skipAuth: true,
  })

  if (result.error) {
    const errorMessage =
      typeof result.error === 'string'
        ? result.error
        : t('apiNotifications.unsubscribeFailed')
    return { success: false, error: errorMessage }
  }

  return { success: true }
}

export default function ThirdPartyUnsubscribeRoute() {
  const { t } = useTranslation('common')
  const data = useLoaderData<UnsubscribeLoaderData>()

  if (data.error) {
    return (
      <StatusPage
        type='error'
        title={data.error}
        actions={[
          { label: t('auth.signin.button'), to: routes.signin, primary: true },
          { label: t('footer.support'), to: routes.contact },
        ]}
      />
    )
  }

  return (
    <StatusPage
      type='success'
      title={t('apiNotifications.reportsUnsubscribed')}
      actions={[
        { label: t('auth.signin.button'), to: routes.signin, primary: true },
      ]}
    />
  )
}
