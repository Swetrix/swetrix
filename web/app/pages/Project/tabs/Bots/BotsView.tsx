import {
  CaretDownIcon,
  InfoIcon,
  RobotIcon,
  ShieldCheckIcon,
  SparkleIcon,
  XIcon,
} from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'

import type { BotScope, BotTrafficParams } from '~/api/api.server'
import { fetchBotTraffic } from '~/hooks/useAnalyticsProxy'
import { DOCS_URL } from '~/lib/constants'
import DashboardHeader from '~/pages/Project/View/components/DashboardHeader'
import { panelControlClasses } from '~/pages/Project/View/components/PanelHeader'
import { PanelEmptyState } from '~/pages/Project/View/Panels'
import {
  ChartErrorState,
  RefetchIndicator,
} from '~/pages/Project/View/v2/loading'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'
import { MetricCard } from '~/pages/Project/tabs/Traffic/MetricCards'
import { useCurrentProject } from '~/providers/CurrentProjectProvider'
import Button from '~/ui/Button'
import Loader from '~/ui/Loader'
import { CompactNumberFlow } from '~/ui/NumberFlow'

import AIReferralPanel from './AIReferralPanel'
import BotActivityChart from './BotActivityChart'
import BotBreakdownPanel, { type BotFilter } from './BotBreakdownPanel'

const scopes = [
  { id: 'all', icon: RobotIcon },
  { id: 'ai', icon: SparkleIcon },
  { id: 'blocked', icon: ShieldCheckIcon },
] as const

const metricsByScope = {
  all: ['total', 'ai', 'allowed', 'blocked'],
  ai: ['ai', 'allowed', 'blocked'],
  blocked: ['blocked', 'ai'],
} as const

const BotsView = () => {
  const { t } = useTranslation('common')
  const { id } = useCurrentProject()
  const { period, timeBucket, timezone } = useViewProjectContext()
  const [searchParams, setSearchParams] = useSearchParams()
  const scope: BotScope =
    scopes.find((item) => item.id === searchParams.get('botScope'))?.id ?? 'all'
  const provider = searchParams.get('botProvider') || undefined
  const purpose = searchParams.get('botPurpose') || undefined
  const params: BotTrafficParams = {
    scope,
    provider,
    purpose,
    timeBucket,
    timezone,
    ...(period === 'custom'
      ? {
          from: searchParams.get('from') || undefined,
          to: searchParams.get('to') || undefined,
        }
      : { period }),
  }
  const query = useQuery({
    queryKey: ['v2', id, 'bots', params],
    queryFn: ({ signal }) => fetchBotTraffic(id, params, signal),
  })
  const report = query.data
  const setFilter = (key: BotFilter | 'botScope', value?: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { preventScrollReset: true })
  }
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
      {provider || purpose ? (
        <div className='mb-3 flex flex-wrap gap-2'>
          {(
            [
              ['botProvider', provider],
              ['botPurpose', purpose],
            ] as const
          ).map(([key, value]) => {
            if (!value) return null
            const label =
              key === 'botPurpose'
                ? t(`project.bots.purposes.${value}`, { defaultValue: value })
                : value
            return (
              <Button
                key={key}
                size='xs'
                variant='secondary'
                className='gap-2'
                onClick={() => setFilter(key)}
                aria-label={t('project.bots.clearFilter', { value: label })}
              >
                {label}
                <XIcon aria-hidden className='size-3' />
              </Button>
            )
          })}
        </div>
      ) : null}
      <section
        className='relative overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-slate-800/60 dark:bg-slate-900/25'
        aria-label={t('project.bots.activity')}
      >
        {query.isFetching && report ? <RefetchIndicator /> : null}
        {query.isError ? (
          <ChartErrorState onRetry={() => void query.refetch()} />
        ) : !report ? (
          <div className='flex h-80 items-center justify-center'>
            <Loader className='pt-0!' />
          </div>
        ) : (
          <div className='px-4 pt-4'>
            <div className='mb-4 flex flex-wrap gap-x-7 gap-y-3'>
              {metricsByScope[scope].map((key) => (
                <MetricCard
                  key={key}
                  label={t(`project.bots.metrics.${key}`)}
                  value={<CompactNumberFlow value={report.summary[key]} />}
                />
              ))}
            </div>
            {report.summary.total > 0 ? (
              <BotActivityChart
                chart={report.chart}
                timeBucket={report.timeBucket}
                scope={scope}
              />
            ) : (
              <PanelEmptyState
                icon={
                  <RobotIcon aria-hidden className='size-5 text-gray-400' />
                }
                message={t('project.bots.empty')}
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
      {report && !query.isError && scope === 'ai' && !purpose ? (
        <div className='mt-3'>
          <AIReferralPanel
            referrals={report.referrals}
            onProviderSelect={(name) => setFilter('botProvider', name)}
          />
        </div>
      ) : null}
      {report && !query.isError && report.summary.total > 0 ? (
        <div className='mt-3 grid gap-3 md:grid-cols-2'>
          <BotBreakdownPanel
            report={report}
            dimensions={['providers', 'bots']}
            blockedOnly={scope === 'blocked'}
            onFilter={setFilter}
          />
          <BotBreakdownPanel
            report={report}
            dimensions={
              scope === 'blocked'
                ? ['reasons', 'purposes']
                : ['purposes', 'reasons']
            }
            blockedOnly={scope === 'blocked'}
            onFilter={setFilter}
            key={scope === 'blocked' ? 'reasons' : 'purposes'}
          />
          <BotBreakdownPanel
            report={report}
            dimensions={['pages']}
            blockedOnly={scope === 'blocked'}
            onFilter={setFilter}
          />
          <BotBreakdownPanel
            report={report}
            dimensions={['countries']}
            blockedOnly={scope === 'blocked'}
            onFilter={setFilter}
          />
        </div>
      ) : null}
    </>
  )
}

export default BotsView
