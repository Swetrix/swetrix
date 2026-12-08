import { useTranslation } from 'react-i18next'

import type { BotTrafficReport } from '~/api/api.server'
import type { Entry } from '~/lib/models/Entry'
import { Panel, PanelEmptyState } from '~/pages/Project/View/Panels'
import Tooltip from '~/ui/Tooltip'

import BotProviderLogo from './BotProviderLogo'

const AIReferralPanel = ({
  referrals,
  getProviderLink,
}: {
  referrals: BotTrafficReport['referrals']
  getProviderLink: (name: string) => string
}) => {
  const { t } = useTranslation('common')
  return (
    <Panel
      id='aiReferrals'
      wide
      name={t('project.bots.referrals')}
      labelHeaderName={t('project.bots.dimensions.providers')}
      valuesHeaderName={t('project.sessions')}
      tooltip={<Tooltip text={t('project.bots.referralsHint')} />}
      data={referrals.map(({ provider, sessions }) => ({
        name: provider,
        count: sessions,
      }))}
      getFilterLabel={({ name }) => t('project.bots.filterBy', { value: name })}
      getFilterLink={(_, provider) =>
        provider ? getProviderLink(provider) : ''
      }
      rowMapper={({ name }: Entry) => (
        <span className='inline-flex items-center gap-1.5'>
          {name ? <BotProviderLogo name={name} /> : null}
          {name}
        </span>
      )}
      hidePercentageInDetails
      customRenderer={
        referrals.length
          ? undefined
          : () => <PanelEmptyState message={t('project.bots.noReferrals')} />
      }
    />
  )
}
export default AIReferralPanel
