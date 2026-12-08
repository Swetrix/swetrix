import { FunnelSimpleIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { BotTrafficReport } from '~/api/api.server'
import CCRow from '~/pages/Project/View/components/CCRow'
import { PanelContainer, PanelEmptyState } from '~/pages/Project/View/Panels'
import countries from '~/utils/isoCountries'

import BotProviderLogo from './BotProviderLogo'

type BotDimension =
  | 'providers'
  | 'purposes'
  | 'bots'
  | 'countries'
  | 'pages'
  | 'reasons'
export type BotFilter = 'botProvider' | 'botPurpose'

const BotBreakdownPanel = ({
  report,
  dimensions,
  blockedOnly,
  onFilter,
}: {
  report: BotTrafficReport
  dimensions: BotDimension[]
  blockedOnly: boolean
  onFilter: (key: BotFilter, value: string) => void
}) => {
  const { t, i18n } = useTranslation('common')
  const [dimension, setDimension] = useState(dimensions[0])
  const rows = report[dimension]
  const title = t(`project.bots.panels.${dimension}`)
  const filter =
    dimension === 'providers'
      ? 'botProvider'
      : dimension === 'purposes'
        ? 'botPurpose'
        : null
  const showBlocked = !blockedOnly && dimension !== 'reasons'
  const tabs = dimensions.map((id) => ({
    id,
    label: t(`project.bots.panels.${id}`),
  }))
  return (
    <PanelContainer
      type={dimension}
      name={title}
      tabs={dimensions.length > 1 ? tabs : undefined}
      activeTabId={dimension}
      onTabChange={(id) => setDimension(id as BotDimension)}
      contentClassName='h-64 overflow-auto scrollbar-thin'
    >
      {rows.length === 0 ? (
        <PanelEmptyState message={t(`project.bots.emptyPanels.${dimension}`)} />
      ) : (
        <table className='w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-0.5 text-sm text-gray-900 dark:text-gray-100'>
          <caption className='sr-only'>{title}</caption>
          <thead className='sticky top-0 z-10 bg-white text-xs font-medium text-gray-500 dark:bg-slate-950 dark:text-gray-400'>
            <tr>
              <th scope='col' className='pb-2 pl-2 text-left font-medium'>
                {t(`project.bots.dimensions.${dimension}`)}
              </th>
              <th
                scope='col'
                className='w-16 pb-2 text-right font-medium sm:w-20'
              >
                {t('project.bots.requests')}
              </th>
              {showBlocked ? (
                <th
                  scope='col'
                  className='w-16 pr-1 pb-2 text-right font-medium sm:w-20'
                >
                  {t('project.bots.blocked')}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const name =
                dimension === 'purposes'
                  ? t(`project.bots.purposes.${row.name}`, {
                      defaultValue: row.name,
                    })
                  : dimension === 'reasons'
                    ? t(
                        `project.settings.botProtectionReport.reasons.${row.name}`,
                        { defaultValue: row.name },
                      )
                    : row.name
              const label = (
                <>
                  {dimension === 'providers' ? (
                    <BotProviderLogo name={row.name} />
                  ) : null}
                  <span className='flex min-w-0 items-center truncate'>
                    {dimension === 'countries' ? (
                      <CCRow
                        cc={row.name}
                        name={
                          countries.getName(row.name, i18n.language) || row.name
                        }
                        language={i18n.language}
                        size={18}
                      />
                    ) : (
                      <span className='truncate'>{name}</span>
                    )}
                  </span>
                  {filter ? (
                    <FunnelSimpleIcon
                      aria-hidden
                      className='size-3 shrink-0 text-gray-500 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
                    />
                  ) : null}
                </>
              )
              return (
                <tr key={row.name} className='group'>
                  <th
                    scope='row'
                    className='relative px-0 text-left font-normal'
                  >
                    <span
                      aria-hidden
                      className='absolute inset-y-0 left-0 rounded-sm bg-blue-50 dark:bg-blue-900/30'
                      style={{
                        width: `${(100 * row.count) / report.summary.total}%`,
                      }}
                    />
                    {filter ? (
                      <button
                        type='button'
                        onClick={() => onFilter(filter, row.name)}
                        title={t('project.bots.filterBy', { value: name })}
                        aria-label={t('project.bots.filterBy', { value: name })}
                        className='relative flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left hover:bg-blue-100/50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:hover:bg-blue-800/25'
                      >
                        {label}
                      </button>
                    ) : (
                      <span
                        title={name}
                        className='relative flex h-8 items-center px-2'
                      >
                        {label}
                      </span>
                    )}
                  </th>
                  <td className='text-right font-medium tabular-nums'>
                    {row.count.toLocaleString(i18n.language)}
                  </td>
                  {showBlocked ? (
                    <td className='pr-1 text-right text-gray-600 tabular-nums dark:text-gray-400'>
                      {row.blocked.toLocaleString(i18n.language)}
                    </td>
                  ) : null}
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </PanelContainer>
  )
}

export default BotBreakdownPanel
