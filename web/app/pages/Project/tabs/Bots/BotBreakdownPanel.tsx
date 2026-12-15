import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { BotDimension, BotParams } from '~/api/v2/types'
import { useInViewOnce } from '~/hooks/useInViewOnce'
import { useBotBreakdownQuery } from '~/hooks/v2/useBotQueries'
import type { Entry } from '~/lib/models/Entry'
import CCRow from '~/pages/Project/View/components/CCRow'
import {
  Panel,
  PanelEmptyState,
  PanelErrorState,
} from '~/pages/Project/View/Panels'
import { nFormatter } from '~/utils/generic'
import countries from '~/utils/isoCountries'

import BotCategoryIcon from './BotCategoryIcon'
import BotProviderLogo from './BotProviderLogo'

export type BotFilter = 'botProvider' | 'botPurpose' | 'botPage' | 'botCountry'

const filtersByDimension: Partial<Record<BotDimension, BotFilter>> = {
  providers: 'botProvider',
  purposes: 'botPurpose',
  pages: 'botPage',
  countries: 'botCountry',
}

const BotBreakdownPanel = ({
  params,
  dimensions,
  getFilterLink,
}: {
  params: BotParams
  dimensions: BotDimension[]
  getFilterLink: (key: BotFilter, value: string) => string
}) => {
  const { t, i18n } = useTranslation('common')
  const [dimension, setDimension] = useState(dimensions[0])
  const { ref, hasBeenInView } = useInViewOnce()
  const query = useBotBreakdownQuery({ ...params, dimension }, hasBeenInView)
  const rows = query.data?.data ?? []
  const filter = filtersByDimension[dimension]

  const displayName = (name: string) => {
    switch (dimension) {
      case 'countries':
        return countries.getName(name, i18n.language) || name
      case 'purposes':
        return t(`project.bots.purposes.${name}`, { defaultValue: name })
      case 'reasons':
        return t(`project.settings.botProtectionReport.reasons.${name}`, {
          defaultValue: name,
        })
      default:
        return name
    }
  }

  return (
    <div className='min-w-0' ref={ref}>
      <Panel
        key={dimension}
        id={dimension}
        name={t(`project.bots.panels.${dimension}`)}
        labelHeaderName={t(`project.bots.dimensions.${dimension}`)}
        valuesHeaderName={t('project.bots.requests')}
        data={rows.map((row) => ({ ...row, label: displayName(row.name) }))}
        totalCount={query.data?.meta.requests}
        isLoading={query.isPending}
        isRefetching={query.isRefetching}
        tabs={
          dimensions.length > 1
            ? dimensions.map((id) => ({
                id,
                label: t(`project.bots.panels.${id}`),
              }))
            : undefined
        }
        activeTabId={dimension}
        onTabChange={(id) => setDimension(id as BotDimension)}
        rowMapper={({ name, label }: Entry) => {
          if (dimension === 'countries') {
            return <CCRow cc={name} name={label} language={i18n.language} />
          }
          if (!name) return label
          if (dimension === 'providers') {
            return (
              <span className='inline-flex items-center gap-1.5'>
                <BotProviderLogo name={name} />
                {label}
              </span>
            )
          }
          if (dimension === 'purposes' || dimension === 'reasons') {
            return (
              <>
                <BotCategoryIcon dimension={dimension} name={name} />
                &nbsp;
                {label}
              </>
            )
          }
          return label
        }}
        getFilterLabel={({ label }) =>
          t('project.bots.filterBy', { value: label })
        }
        disableRowClick={!filter}
        getFilterLink={(_, name) =>
          filter && name ? getFilterLink(filter, name) : ''
        }
        detailsExtraColumns={
          params.scope !== 'blocked' && dimension !== 'reasons'
            ? [
                {
                  header: t('project.bots.blocked'),
                  sortLabel: 'blocked',
                  getSortValue: (row) => row.blocked ?? 0,
                  render: (row) => row.blocked?.toLocaleString(i18n.language),
                  renderInPanel: (row) => nFormatter(row.blocked ?? 0, 1),
                },
              ]
            : undefined
        }
        customRenderer={
          query.isLoadingError
            ? () => <PanelErrorState onRetry={() => void query.refetch()} />
            : query.data && rows.length === 0
              ? () => (
                  <PanelEmptyState
                    message={t(`project.bots.emptyPanels.${dimension}`)}
                  />
                )
              : undefined
        }
      />
    </div>
  )
}

export default BotBreakdownPanel
