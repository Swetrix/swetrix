import {
  CaretDownIcon,
  InfoIcon,
  HeadCircuitIcon,
  ShieldCheckIcon,
  SparkleIcon,
  XIcon,
} from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'

import type { BotParams, BotScope } from '~/api/v2/types'
import {
  useBotSummaryQuery,
  useBotTimeseriesQuery,
} from '~/hooks/v2/useBotQueries'
import { DOCS_URL } from '~/lib/constants'
import DashboardHeader from '~/pages/Project/View/components/DashboardHeader'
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
import Button from '~/ui/Button'
import { CompactNumberFlow } from '~/ui/NumberFlow'
import countries from '~/utils/isoCountries'

import AIReferralPanel from './AIReferralPanel'
import BotActivityChart from './BotActivityChart'
import BotActivityEmptyState from './BotActivityEmptyState'
import BotBreakdownPanel, { type BotFilter } from './BotBreakdownPanel'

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

const BotsView = () => {
  const { t, i18n } = useTranslation('common')
  const { period, timeBucket, timezone } = useViewProjectContext()
  const [searchParams, setSearchParams] = useSearchParams()
  const scope: BotScope =
    scopes.find((item) => item.id === searchParams.get('botScope'))?.id ?? 'all'
  const provider = searchParams.get('botProvider') || undefined
  const purpose = searchParams.get('botPurpose') || undefined
  const page = searchParams.get('botPage') || undefined
  const country = searchParams.get('botCountry') || undefined
  const filters = [
    ['botProvider', provider],
    [
      'botPurpose',
      purpose &&
        t(`project.bots.purposes.${purpose}`, { defaultValue: purpose }),
    ],
    ['botPage', page],
    [
      'botCountry',
      country && (countries.getName(country, i18n.language) || country),
    ],
  ] as const
  const hasFilters = filters.some(([, value]) => Boolean(value))
  const params: BotParams = {
    scope,
    provider,
    purpose,
    page,
    country,
    timeBucket,
    timezone,
    ...(period === 'custom'
      ? {
          from: searchParams.get('from') || undefined,
          to: searchParams.get('to') || undefined,
        }
      : { period }),
  }
  const summaryQuery = useBotSummaryQuery(params)
  const timeseriesQuery = useBotTimeseriesQuery(params)
  const summary = summaryQuery.data?.data
  const chart = timeseriesQuery.data?.data
  const isEmpty = summary?.total === 0
  const chartEmpty =
    chart && !chart.allowed.some(Boolean) && !chart.blocked.some(Boolean)

  const getFilterLink = (key: BotFilter | 'botScope', value?: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    return `?${next.toString()}`
  }
  const setFilter = (key: BotFilter | 'botScope', value?: string) => {
    setSearchParams(getFilterLink(key, value), { preventScrollReset: true })
  }
  const clearBotFilters = () => {
    const next = new URLSearchParams(searchParams)
    for (const [key] of filters) next.delete(key)
    setSearchParams(next, { preventScrollReset: true })
  }

  const emptyState = (
    <BotActivityEmptyState
      scope={scope}
      filtered={hasFilters}
      onClearFilters={clearBotFilters}
      onShowAll={() => setFilter('botScope')}
    />
  )

  return (
    <>
      <DashboardHeader
        showSearchButton={false}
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
                  if (key !== scope)
                    setFilter('botScope', key === 'all' ? undefined : key)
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
      {hasFilters ? (
        <div className='mb-3 flex flex-wrap gap-2'>
          {filters.map(([key, label]) => {
            if (!label) return null
            return (
              <Button
                key={key}
                size='xs'
                variant='secondary'
                className='max-w-full gap-2'
                onClick={() => setFilter(key)}
                aria-label={t('project.bots.clearFilter', { value: label })}
              >
                <span className='truncate' title={label}>
                  {label}
                </span>
                <XIcon aria-hidden className='size-3 shrink-0' />
              </Button>
            )
          })}
        </div>
      ) : null}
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
        <AIReferralPanel
          params={params}
          hideWhenEmpty={isEmpty}
          getProviderLink={(name) => getFilterLink('botProvider', name)}
        />
        {!isEmpty ? (
          <>
            <BotBreakdownPanel
              params={params}
              dimensions={['providers', 'bots']}
              getFilterLink={getFilterLink}
            />
            <BotBreakdownPanel
              params={params}
              dimensions={
                scope === 'blocked'
                  ? ['reasons', 'purposes']
                  : ['purposes', 'reasons']
              }
              getFilterLink={getFilterLink}
              key={scope === 'blocked' ? 'reasons' : 'purposes'}
            />
            <BotBreakdownPanel
              params={params}
              dimensions={['pages']}
              getFilterLink={getFilterLink}
            />
            <BotBreakdownPanel
              params={params}
              dimensions={['countries']}
              getFilterLink={getFilterLink}
            />
          </>
        ) : null}
      </div>
    </>
  )
}

export default BotsView
