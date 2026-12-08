import { useTranslation } from 'react-i18next'

import type { BotTrafficReport } from '~/api/api.server'
import { PanelContainer } from '~/pages/Project/View/Panels'
import Tooltip from '~/ui/Tooltip'

import BotProviderLogo from './BotProviderLogo'

const AIReferralPanel = ({
  referrals,
  onProviderSelect,
}: {
  referrals: BotTrafficReport['referrals']
  onProviderSelect: (name: string) => void
}) => {
  const { t, i18n } = useTranslation('common')
  return (
    <PanelContainer
      type='aiReferrals'
      name={t('project.bots.referrals')}
      contentClassName='min-w-0'
      tooltip={<Tooltip text={t('project.bots.referralsHint')} />}
    >
      {referrals.length ? (
        <ul className='grid gap-x-5 gap-y-1 sm:grid-cols-2 lg:grid-cols-3'>
          {referrals.map(({ provider, sessions }) => (
            <li key={provider}>
              <button
                type='button'
                onClick={() => onProviderSelect(provider)}
                title={t('project.bots.filterBy', { value: provider })}
                className='group relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-sm px-2 py-2 text-left text-sm text-gray-900 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-gray-100 dark:hover:bg-slate-800/60'
              >
                <span className='flex min-w-0 items-center gap-2'>
                  <BotProviderLogo name={provider} />
                  <span className='truncate'>{provider}</span>
                </span>
                <span className='font-medium tabular-nums'>
                  {sessions.toLocaleString(i18n.language)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className='px-1 pb-1 text-sm text-gray-500 dark:text-gray-400'>
          {t('project.bots.noReferrals')}
        </p>
      )}
    </PanelContainer>
  )
}
export default AIReferralPanel
