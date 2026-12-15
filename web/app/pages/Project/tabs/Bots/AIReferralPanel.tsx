import { useTranslation } from 'react-i18next'

import type { BotParams } from '~/api/v2/types'
import { useBotReferralsQuery } from '~/hooks/v2/useBotQueries'
import type { Entry } from '~/lib/models/Entry'
import {
  Panel,
  PanelEmptyState,
  PanelErrorState,
} from '~/pages/Project/View/Panels'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'
import Tooltip from '~/ui/Tooltip'

import BotProviderLogo from './BotProviderLogo'

const AIReferralPanel = ({
  params,
  hideWhenEmpty,
}: {
  params: BotParams
  hideWhenEmpty: boolean
}) => {
  const { t } = useTranslation('common')
  const { getFilterLink } = useViewProjectContext()
  const query = useBotReferralsQuery(params)
  const referrals = query.data?.data ?? []

  if (!query.isEnabled || (hideWhenEmpty && query.data && !referrals.length)) {
    return null
  }

  return (
    <Panel
      id='aiReferrals'
      wide
      isLoading={query.isPending}
      isRefetching={query.isRefetching}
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
        provider ? getFilterLink('provider', provider) : ''
      }
      rowMapper={({ name }: Entry) => (
        <span className='inline-flex items-center gap-1.5'>
          {name ? <BotProviderLogo name={name} /> : null}
          {name}
        </span>
      )}
      hidePercentageInDetails
      customRenderer={
        query.isLoadingError
          ? () => <PanelErrorState onRetry={() => void query.refetch()} />
          : query.data && !referrals.length
            ? () => <PanelEmptyState message={t('project.bots.noReferrals')} />
            : undefined
      }
    />
  )
}
export default AIReferralPanel
