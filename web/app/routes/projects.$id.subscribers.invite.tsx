import { useTranslation } from 'react-i18next'
import type { LoaderFunctionArgs, MetaFunction } from 'react-router'
import { useLoaderData } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import { serverFetch } from '~/api/api.server'
import { getInstance } from '~/i18next.server'
import { getOgImageUrl } from '~/lib/constants'
import StatusPage from '~/ui/StatusPage'
import routes from '~/utils/routes'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'

export const meta: MetaFunction = () => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')

  return [
    ...getTitle(t('titles.invitation')),
    ...getDescription(t('description.default')),
    ...getPreviewImage(
      getOgImageUrl(t('titles.invitation'), t('description.default')),
    ),
  ]
}

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export interface SubscriberInviteLoaderData {
  success: boolean
  error?: string
}

export async function loader({
  context,
  request,
  params,
}: LoaderFunctionArgs): Promise<SubscriberInviteLoaderData> {
  const { t } = getInstance(context)
  const { id } = params
  const url = new URL(request.url)
  const token = url.searchParams.get('token')

  if (!id || !token) {
    return { success: false, error: t('auth.invitation.invalidLink') }
  }

  const result = await serverFetch(
    request,
    `project/${id}/subscribers/invite?token=${token}`,
    {
      skipAuth: true,
    },
  )

  if (result.error) {
    const errorMessage =
      typeof result.error === 'string'
        ? result.error
        : t('apiNotifications.invalidOrExpiredToken')
    return { success: false, error: errorMessage }
  }

  return { success: true }
}

export default function SubscriberInviteRoute() {
  const { t } = useTranslation('common')
  const data = useLoaderData<SubscriberInviteLoaderData>()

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
      title={t('auth.invitation.accepted')}
      actions={[
        { label: t('common.dashboard'), to: routes.dashboard, primary: true },
      ]}
    />
  )
}
