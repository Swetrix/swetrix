import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useFetcher } from 'react-router'

import type { DetailedOrganisation } from '~/lib/models/Organisation'
import { useAuth } from '~/providers/AuthProvider'
import type { OrganisationSettingsActionData } from '~/routes/organisations.$id'
import { Link } from '~/ui/Link'
import { Switch } from '~/ui/Switch'
import { Text } from '~/ui/Text'
import routes from '~/utils/routes'

export default function TwoFactorPolicy({
  organisation,
}: {
  organisation: DetailedOrganisation
}) {
  const { t, i18n } = useTranslation('common')
  const { user } = useAuth()
  const fetcher = useFetcher<OrganisationSettingsActionData>()
  const ownMembership = organisation.members.find(
    (member) => member.user.email === user?.email,
  )
  const canChange = ownMembership?.user.isTwoFactorAuthenticationEnabled
  const pending = fetcher.formData?.get('required')
  const changes = organisation.twoFactorPolicyChanges
  const dateFormat = useMemo(() => {
    const formatter = (timeZone: string) =>
      new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
      })

    try {
      return formatter(user?.timezone || 'UTC')
    } catch {
      return formatter('UTC')
    }
  }, [i18n.language, user?.timezone])

  return (
    <section className='mt-8 border-t border-gray-200 pt-6 dark:border-slate-700/80'>
      <Switch
        label={t('organisations.settings.requireTwoFactor')}
        checked={
          pending
            ? pending === 'true'
            : organisation.requireTwoFactorAuthentication
        }
        disabled={!canChange || fetcher.state !== 'idle'}
        onChange={(required) =>
          fetcher.submit(
            {
              intent: 'update-two-factor-requirement',
              required: String(required),
            },
            { method: 'post' },
          )
        }
      />
      <Text as='p' size='sm' colour='secondary' className='mt-2'>
        {t('organisations.settings.requireTwoFactorHint')}
      </Text>
      {!canChange ? (
        <Link
          to={routes.two_factor_settings}
          className='mt-2 inline-block text-sm underline'
        >
          {t('organisations.settings.enableTwoFactorFirst')}
        </Link>
      ) : null}
      {fetcher.state === 'idle' && fetcher.data?.error ? (
        <p role='alert' className='mt-2 text-sm text-red-700 dark:text-red-400'>
          {fetcher.data.error}
        </p>
      ) : null}
      {changes?.length ? (
        <details className='mt-4 text-sm'>
          <summary className='w-fit cursor-pointer font-medium'>
            {t('organisations.settings.recentTwoFactorChanges')}
          </summary>
          <ul className='mt-2 divide-y divide-gray-200 dark:divide-slate-800'>
            {changes.map((change) => (
              <li
                key={change.id}
                className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2'
              >
                <span>
                  {t(
                    change.required
                      ? 'organisations.settings.twoFactorRequiredBy'
                      : 'organisations.settings.twoFactorOptionalBy',
                    {
                      actor:
                        change.actorEmail ||
                        t('organisations.settings.deletedAccount'),
                    },
                  )}
                </span>
                <time
                  dateTime={change.created}
                  className='text-gray-600 dark:text-gray-400'
                >
                  {dateFormat.format(new Date(change.created))}
                </time>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  )
}
