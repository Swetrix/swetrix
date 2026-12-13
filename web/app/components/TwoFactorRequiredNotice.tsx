import { useTranslation } from 'react-i18next'

import Alert from '~/ui/Alert'
import { Link } from '~/ui/Link'
import routes from '~/utils/routes'

export default function TwoFactorRequiredNotice({
  organisations,
}: {
  organisations: string[]
}) {
  const { t, i18n } = useTranslation('common')

  return (
    <Alert variant='warning' title={t('dashboard.twoFactorRequired')}>
      {t('dashboard.twoFactorOrganisations', {
        organisations: new Intl.ListFormat(i18n.language).format(organisations),
      })}{' '}
      <Link to={routes.two_factor_settings} className='font-medium underline'>
        {t('profileSettings.2faEnableBtn')}
      </Link>
    </Alert>
  )
}

export function TwoFactorRequiredPage({
  organisation,
}: {
  organisation: string
}) {
  const { t } = useTranslation('common')

  return (
    <div className='mx-auto min-h-min-footer max-w-2xl px-4 py-12'>
      <TwoFactorRequiredNotice organisations={[organisation]} />
      <Link
        to={routes.dashboard}
        className='mt-4 inline-block text-sm underline'
      >
        {t('titles.dashboard')}
      </Link>
    </div>
  )
}
