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

export interface OrganisationInviteLoaderData {
  success: boolean
  error?: string
}

export async function loader({
  context,
  request,
  params,
}: LoaderFunctionArgs): Promise<OrganisationInviteLoaderData> {
  const { t } = getInstance(context)
  const { id } = params

  if (!id) {
    return { success: false, error: t('auth.invitation.invalidLink') }
  }

  const result = await serverFetch(request, `/user/organisation/${id}`, {
    method: 'POST',
  })

  if (result.error) {
    const errorMessage =
      typeof result.error === 'string'
        ? result.error
        : t('auth.invitation.acceptFailed')
    return { success: false, error: errorMessage }
  }

  return { success: true }
}

export default function OrganisationInviteRoute() {
  const { t } = useTranslation('common')
  const data = useLoaderData<OrganisationInviteLoaderData>()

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
      title={t('apiNotifications.acceptOrganisationInvitation')}
      actions={[
        { label: t('common.dashboard'), to: routes.dashboard, primary: true },
      ]}
    />
  )
}
