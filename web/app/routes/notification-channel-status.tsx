import { useTranslation } from 'react-i18next'
import type { LoaderFunctionArgs } from 'react-router'
import { useLoaderData } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import StatusPage from '~/ui/StatusPage'
import routes from '~/utils/routes'
import { createNoIndexMeta } from '~/utils/seo'

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export const meta = createNoIndexMeta('titles.notificationChannel')

interface NotificationChannelStatusLoaderData {
  result: 'confirmed' | 'unsubscribed' | null
}

export function loader({
  request,
}: LoaderFunctionArgs): NotificationChannelStatusLoaderData {
  const result = new URL(request.url).searchParams.get('result')

  return {
    result: result === 'confirmed' || result === 'unsubscribed' ? result : null,
  }
}

export default function NotificationChannelStatusRoute() {
  const { t } = useTranslation('common')
  const { result } = useLoaderData<NotificationChannelStatusLoaderData>()

  if (result === 'confirmed') {
    return (
      <StatusPage
        type='success'
        title={t('notificationChannels.confirmed')}
        actions={[
          {
            label: t('common.continueToDashboard'),
            to: routes.dashboard,
            primary: true,
          },
        ]}
      />
    )
  }

  if (result === 'unsubscribed') {
    return (
      <StatusPage
        type='success'
        title={t('notificationChannels.unsubscribed')}
        actions={[
          { label: t('auth.signin.button'), to: routes.signin, primary: true },
        ]}
      />
    )
  }

  return (
    <StatusPage
      type='error'
      title={t('notificationChannels.invalidStatus')}
      actions={[
        { label: t('common.dashboard'), to: routes.dashboard, primary: true },
        { label: t('footer.support'), to: routes.contact },
      ]}
    />
  )
}
