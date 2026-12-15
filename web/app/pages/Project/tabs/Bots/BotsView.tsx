import {
  CaretDownIcon,
  InfoIcon,
  HeadCircuitIcon,
  ShieldCheckIcon,
  SparkleIcon,
} from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'

import type { BotParams, BotScope } from '~/api/v2/types'
import {
  getBotScope,
  useBotSummaryQuery,
  useBotTimeseriesQuery,
} from '~/hooks/v2/useBotQueries'
import { useV2CommonParams } from '~/hooks/v2/useV2Queries'
import { DOCS_URL } from '~/lib/constants'
import DashboardHeader from '~/pages/Project/View/components/DashboardHeader'
import Filters from '~/pages/Project/View/components/Filters'
import { panelControlClasses } from '~/pages/Project/View/components/PanelHeader'
import {
  ChartErrorState,
  ChartLoadingState,
  RefetchIndicator,
} from '~/pages/Project/View/v2/loading'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'
import {
  MetricCard,
  MetricRetry,
} from '~/pages/Project/tabs/Traffic/MetricCards'
import { CompactNumberFlow } from '~/ui/NumberFlow'
import { removeFiltersFromUrl } from '~/utils/analyticsUrl'

import AIReferralPanel from './AIReferralPanel'
import BotActivityChart from './BotActivityChart'
import BotActivityEmptyState from './BotActivityEmptyState'
import BotBreakdownPanel from './BotBreakdownPanel'

const scopes = [
  { id: 'all', icon: HeadCircuitIcon },
  { id: 'ai', icon: SparkleIcon },
  { id: 'blocked', icon: ShieldCheckIcon },
] as const

const metricsByScope = {
  all: ['total', 'ai', 'allowed', 'blocked'],
  ai: ['ai', 'allowed', 'blocked'],
  blocked: ['blocked', 'ai'],
} as const

const BotsView = ({ tnMapping }: { tnMapping: Record<string, string> }) => {
  const { t } = useTranslation('common')
  const { timeBucket } = useViewProjectContext()
  const { common } = useV2CommonParams('bots')
  const [searchParams, setSearchParams] = useSearchParams()
  const scope = getBotScope(searchParams)
  const params: BotParams = { ...common, scope, timeBucket }
  const summaryQuery = useBotSummaryQuery(params)
  const timeseriesQuery = useBotTimeseriesQuery(params)
  const summary = summaryQuery.data?.data
  const chart = timeseriesQuery.data?.data
  const isEmpty = summary?.total === 0
  const chartEmpty =
    chart && !chart.allowed.some(Boolean) && !chart.blocked.some(Boolean)

  const setScope = (value: BotScope) => {
    const next = new URLSearchParams(searchParams)
    if (value === 'all') next.delete('botScope')
    else next.set('botScope', value)
    setSearchParams(next, { preventScrollReset: true })
  }

  const emptyState = (
    <BotActivityEmptyState
      scope={scope}
      filtered={Boolean(params.filters?.length)}
      onClearFilters={() =>
        setSearchParams(removeFiltersFromUrl(searchParams), {
          preventScrollReset: true,
        })
      }
      onShowAll={() => setScope('all')}
    />
  )

  return (
    <>
      <DashboardHeader
        showLiveVisitors={false}
        showCompare={false}
        leftContent={
          <fieldset
            aria-label={t('project.bots.title')}
            className='flex items-center gap-0.5 rounded-md'
          >
            {scopes.map(({ id: key, icon: Icon }) => (
              <button
                type='button'
                key={key}
                aria-pressed={key === scope}
                onClick={() => {
                  if (key !== scope) setScope(key)
                }}
                className={panelControlClasses(key === scope)}
              >
                <Icon aria-hidden className='mr-1.5 size-4' />
                {t(`project.bots.scopes.${key}`)}
              </button>
            ))}
          </fieldset>
        }
      />
      <Filters className='mb-3' tnMapping={tnMapping} />
      <section
        className='relative overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-slate-800/60 dark:bg-slate-900/25'
        aria-label={t('project.bots.activity')}
      >
        {summaryQuery.isRefetching || timeseriesQuery.isRefetching ? (
          <RefetchIndicator />
        ) : null}
        {isEmpty ? (
          emptyState
        ) : (
          <div className='p-4'>
            <div className='mb-5 flex flex-wrap justify-center gap-5 lg:justify-start'>
              {metricsByScope[scope].map((key) => (
                <MetricCard
                  key={key}
                  label={t(`project.bots.metrics.${key}`)}
                  isLoading={summaryQuery.isPending}
                  isError={summaryQuery.isLoadingError}
                  value={summary && <CompactNumberFlow value={summary[key]} />}
                />
              ))}
              {summaryQuery.isLoadingError ? (
                <MetricRetry onRetry={() => void summaryQuery.refetch()} />
              ) : null}
            </div>
            {timeseriesQuery.isLoadingError ? (
              <ChartErrorState onRetry={() => void timeseriesQuery.refetch()} />
            ) : !chart || (chartEmpty && summaryQuery.isPending) ? (
              <ChartLoadingState className='mt-5 md:mt-0' />
            ) : chartEmpty ? (
              emptyState
            ) : (
              <BotActivityChart
                chart={chart}
                timeBucket={timeseriesQuery.data?.meta.timeBucket ?? timeBucket}
                scope={scope}
              />
            )}
          </div>
        )}
        <details className='group border-t border-gray-200 px-4 py-2.5 text-xs text-gray-600 dark:border-slate-800/60 dark:text-gray-400'>
          <summary className='flex w-fit cursor-pointer list-none items-center gap-1.5 rounded font-medium focus-visible:outline-offset-2'>
            <InfoIcon aria-hidden className='size-4' />
            {t('project.bots.coverageTitle')}
            <CaretDownIcon
              aria-hidden
              className='size-3 group-open:rotate-180'
            />
          </summary>
          <p className='mt-2 max-w-3xl leading-relaxed'>
            {t('project.bots.coverage')}
          </p>
          <p className='mt-1 max-w-3xl leading-relaxed'>
            {t('project.bots.retention')}{' '}
            <a
              href={`${DOCS_URL}/analytics-dashboard/bots`}
              target='_blank'
              rel='noopener noreferrer'
              className='font-medium underline underline-offset-2'
            >
              {t('project.bots.docs')}
            </a>
          </p>
        </details>
      </section>
      <div className='mt-3 grid grid-cols-1 gap-3 empty:hidden sm:grid-cols-2'>
        <AIReferralPanel params={params} hideWhenEmpty={isEmpty} />
        {!isEmpty ? (
          <>
            <BotBreakdownPanel
              params={params}
              dimensions={['providers', 'bots']}
            />
            <BotBreakdownPanel
              params={params}
              dimensions={
                scope === 'blocked'
                  ? ['reasons', 'purposes']
                  : ['purposes', 'reasons']
              }
              key={scope === 'blocked' ? 'reasons' : 'purposes'}
            />
            <BotBreakdownPanel params={params} dimensions={['pages']} />
            <BotBreakdownPanel params={params} dimensions={['countries']} />
          </>
        ) : null}
      </div>
    </>
  )
}

export default BotsView
