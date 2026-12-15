import { useTranslation } from 'react-i18next'
import type { LoaderFunctionArgs } from 'react-router'
import { redirect } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import { serverFetch } from '~/api/api.server'
import StatusPage from '~/ui/StatusPage'
import routes from '~/utils/routes'
import { createNoIndexMeta } from '~/utils/seo'

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export const meta = createNoIndexMeta('titles.unsubscribeNotifications')

export async function loader({
  request,
  params,
}: LoaderFunctionArgs): Promise<Response | null> {
  const { token } = params

  if (!token) return null

  const result = await serverFetch<{ success: boolean }>(
    request,
    `notification-channel/unsubscribe/${encodeURIComponent(token)}`,
    { method: 'POST', skipAuth: true },
  )

  if (!result.error && result.data?.success === true) {
    return redirect('/notification-channel-status?result=unsubscribed', 302)
  }

  return null
}

export default function NotificationChannelUnsubscribeRoute() {
  const { t } = useTranslation('common')
  return (
    <StatusPage
      type='error'
      title={t('notificationChannels.invalidUnsubscribe')}
      actions={[
        { label: t('auth.signin.button'), to: routes.signin, primary: true },
        { label: t('footer.support'), to: routes.contact },
      ]}
    />
  )
}
