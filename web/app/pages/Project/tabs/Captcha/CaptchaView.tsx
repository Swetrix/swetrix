import _isEmpty from 'lodash/isEmpty'
import _map from 'lodash/map'
import {
  CompassIcon,
  MapPinIcon,
  MonitorIcon,
  DevicesIcon,
  GaugeIcon,
  WarningIcon,
  ClockIcon,
  ShieldCheckIcon,
} from '@phosphor-icons/react'
import { useMemo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import {
  useCompareSummaryQuery,
  useSummaryQuery,
  useTimeseriesQuery,
} from '~/hooks/v2/useV2Queries'
import { chartTypes } from '~/lib/constants'
import { Entry } from '~/lib/models/Entry'
import {
  MetricCard,
  MetricRetry,
} from '~/pages/Project/tabs/Traffic/MetricCards'
import { useCurrentProject } from '~/providers/CurrentProjectProvider'
import { useTheme } from '~/providers/ThemeProvider'
import { CompactNumberFlow, DurationFlow, PercentFlow } from '~/ui/NumberFlow'
import { nFormatter } from '~/utils/generic'

import CCRow from '../../View/components/CCRow'
import DashboardHeader from '../../View/components/DashboardHeader'
import Filters from '../../View/components/Filters'
import ProjectViewHeaderActions from '../../View/components/ProjectViewHeaderActions'
import { PanelEmptyState } from '../../View/Panels'
import { BreakdownPanel, BreakdownSubTab } from '../../View/v2/BreakdownPanel'
import {
  ChartErrorState,
  ChartLoadingState,
  RefetchIndicator,
} from '../../View/v2/loading'
import { useViewProjectContext } from '../../View/ViewProject'
import { getDeviceRowMapper } from '../../View/ViewProject.helpers'

import { pivotCaptchaTimeseries } from './adapters'
import { CaptchaChart } from './CaptchaChart'
import NoCaptchaEvents from './NoCaptchaEvents'
import WaitingForCaptchaEvent from './WaitingForCaptchaEvent'

const PANELS_ORDER = [
  'country',
  'browser',
  'os',
  'device',
  'captcha_event',
  'captcha_difficulty',
  'solve_time',
  'captcha_reason',
] as const

const iconClassName = 'w-6 h-6'
const panelIconMapping: Record<string, React.ReactNode> = {
  country: <MapPinIcon className={iconClassName} />,
  device: <DevicesIcon className={iconClassName} />,
  browser: <CompassIcon className={iconClassName} />,
  os: <MonitorIcon className={iconClassName} />,
  captcha_event: <ShieldCheckIcon className={iconClassName} />,
  captcha_difficulty: <GaugeIcon className={iconClassName} />,
  captcha_reason: <WarningIcon className={iconClassName} />,
  solve_time: <ClockIcon className={iconClassName} />,
}

export const captchaTypeNameMapping = (t: any) => ({
  country: t('project.mapping.cc'),
  device: t('project.mapping.dv'),
  browser: t('project.mapping.br'),
  os: t('project.mapping.os'),
  captcha_event: t('project.mapping.captcha_event'),
  captcha_difficulty: t('project.mapping.captcha_difficulty'),
  captcha_reason: t('project.mapping.captcha_reason'),
  solve_time: t('project.mapping.solve_time'),
})

interface CaptchaViewProps {
  projectId: string
}

const CaptchaView = (_props: CaptchaViewProps) => {
  const { theme } = useTheme()
  const { project } = useCurrentProject()
  const { timeBucket, timeFormat, filters, rotateXAxis, isActiveCompare } =
    useViewProjectContext()

  const {
    t,
    i18n: { language },
  } = useTranslation('common')

  const waitingForEvents = !_isEmpty(project) && !project?.isCaptchaDataExists
  const summaryOptions = {
    enabled: !waitingForEvents,
    includeBreakdowns: false,
  }
  const summaryQuery = useSummaryQuery('captcha', summaryOptions)
  const compareSummaryQuery = useCompareSummaryQuery('captcha', summaryOptions)
  const timeseriesQuery = useTimeseriesQuery('captcha', {
    enabled: !waitingForEvents,
  })

  const summary = summaryQuery.data?.data
  const summaryData = summary?.current ?? null
  const summaryCompareData = isActiveCompare
    ? compareSummaryQuery.data?.data.current
    : summary?.previous

  const chartData = useMemo(
    () => pivotCaptchaTimeseries(timeseriesQuery.data?.data),
    [timeseriesQuery.data],
  )

  const dataNames = useMemo(
    () => ({
      results: t('project.captchaCompletions'),
      generated: t('project.captchaAnalytics.generated'),
      passed: t('project.captchaAnalytics.passed'),
      failed: t('project.captchaAnalytics.failed'),
      validationFailed: t('project.captchaAnalytics.events.validation_fail'),
      replayed: t('project.captchaAnalytics.events.replay'),
    }),
    [t],
  )

  const tnMapping = captchaTypeNameMapping(t)

  const emptySummary = !summaryData?.generated && !summaryData?.passed
  const isSummaryLoading =
    summaryQuery.isPending || (summaryQuery.isPlaceholderData && emptySummary)
  const isChartLoading =
    timeseriesQuery.isPending ||
    (timeseriesQuery.isPlaceholderData && (emptySummary || !chartData.x.length))

  const isRefetching =
    summaryQuery.isRefetching ||
    timeseriesQuery.isRefetching ||
    compareSummaryQuery.isFetching

  const panels = useMemo(
    () =>
      _map(PANELS_ORDER, (dimension) => ({
        dimension,
        name: tnMapping[dimension],
        subTabs: [
          {
            id: dimension,
            label: t(`project.panelTabs.${dimension}`),
            dimension,
          },
        ] as BreakdownSubTab[],
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  )

  const formatReason = useCallback(
    (value?: string | null) =>
      value
        ? t(`project.captchaAnalytics.reasons.${value}`, {
            defaultValue: value,
          })
        : t('common.notAvailable'),
    [t],
  )

  const formatDifficulty = useCallback(
    (value?: string | null) => {
      switch (Number(value)) {
        case 2:
          return t('project.settings.captcha.difficultyLevels.veryEasy')
        case 3:
          return t('project.settings.captcha.difficultyLevels.easy')
        case 4:
          return t('project.settings.captcha.difficultyLevels.medium')
        case 5:
          return t('project.settings.captcha.difficultyLevels.hard')
        case 6:
          return t('project.settings.captcha.difficultyLevels.veryHard')
        default:
          return t('project.captchaAnalytics.difficultyValue', { value })
      }
    },
    [t],
  )

  const rowMapper = useCallback(
    (entry: Entry, subTabId: string) => {
      const { name: entryName, cc } = entry

      if (subTabId === 'country') {
        if (cc !== undefined) {
          return (
            <CCRow cc={cc} name={entryName || undefined} language={language} />
          )
        }
        return <CCRow cc={entryName} language={language} />
      }

      if (
        subTabId === 'browser' ||
        subTabId === 'os' ||
        subTabId === 'device'
      ) {
        const v1Tab =
          subTabId === 'browser' ? 'br' : subTabId === 'os' ? 'os' : 'dv'
        const mapper = getDeviceRowMapper(v1Tab, theme, t) as
          | ((entry: Entry) => React.ReactNode)
          | undefined
        return mapper ? mapper(entry) : entryName
      }

      if (subTabId === 'captcha_event') {
        return t(`project.captchaAnalytics.events.${entryName}`, {
          defaultValue: entryName ?? t('common.notAvailable'),
        })
      }

      if (subTabId === 'captcha_reason') {
        return formatReason(entryName)
      }

      if (subTabId === 'captcha_difficulty') {
        return formatDifficulty(entryName)
      }

      return entryName
    },
    [language, theme, t, formatReason, formatDifficulty],
  )

  const formatNumber = (value: number, type: 'main' | 'badge') =>
    type === 'badge' ? (
      `${value > 0 ? '+' : ''}${nFormatter(value, 1)}`
    ) : (
      <CompactNumberFlow value={value} />
    )
  const isFiniteNumber = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value)
  const formatPercent = (
    value: number | null | undefined,
    type: 'main' | 'badge',
  ) => {
    if (!isFiniteNumber(value)) {
      return t('common.notAvailable')
    }

    return type === 'badge' ? (
      `${value > 0 ? '+' : ''}${value.toFixed(1)}%`
    ) : (
      <PercentFlow value={value} />
    )
  }
  const formatSecondsChange = (value: number) =>
    t('common.secondsShort', {
      amount: `${value > 0 ? '+' : value < 0 ? '-' : ''}${Math.abs(Number(value || 0)).toFixed(2)}`,
    })

  const summaryCards = [
    {
      label: t('project.captchaAnalytics.generated'),
      value: summaryData?.generated,
      change:
        summaryData && summaryCompareData
          ? (summaryData.generated || 0) - (summaryCompareData.generated || 0)
          : undefined,
      goodChangeDirection: 'down' as const,
      valueMapper: formatNumber,
    },
    {
      label: t('project.captchaAnalytics.passed'),
      value: summaryData?.passed,
      change:
        summaryData && summaryCompareData
          ? (summaryData.passed || 0) - (summaryCompareData.passed || 0)
          : undefined,
      goodChangeDirection: 'down' as const,
      valueMapper: formatNumber,
    },
    {
      label: t('project.captchaAnalytics.passRate'),
      value: summaryData?.passRate,
      change:
        summaryData &&
        summaryCompareData &&
        isFiniteNumber(summaryData.passRate) &&
        isFiniteNumber(summaryCompareData.passRate)
          ? summaryData.passRate - summaryCompareData.passRate
          : undefined,
      goodChangeDirection: 'down' as const,
      valueMapper: formatPercent,
    },
    {
      label: t('project.captchaAnalytics.medianSolve'),
      value: summaryData?.solveP50,
      change:
        summaryData &&
        summaryCompareData &&
        (summaryData.solveP50 || 0) > 0 &&
        (summaryCompareData.solveP50 || 0) > 0
          ? (summaryData.solveP50 || 0) - (summaryCompareData.solveP50 || 0)
          : undefined,
      goodChangeDirection: 'up' as const,
      valueMapper: (value: number, type: 'main' | 'badge') =>
        type === 'badge' ? (
          formatSecondsChange(value)
        ) : (
          <DurationFlow value={value} showMs />
        ),
    },
  ]

  const summaryCardsRow = (
    <div className='mb-5 flex flex-wrap justify-center gap-5 lg:justify-start'>
      {summaryCards.map((card) => (
        <MetricCard
          key={card.label}
          isLoading={isSummaryLoading}
          isError={summaryQuery.isLoadingError}
          label={card.label}
          value={card.value}
          change={card.change}
          goodChangeDirection={card.goodChangeDirection}
          valueMapper={card.valueMapper}
        />
      ))}
      {summaryQuery.isLoadingError ? (
        <MetricRetry onRetry={() => void summaryQuery.refetch()} />
      ) : null}
    </div>
  )

  if (waitingForEvents) {
    return <WaitingForCaptchaEvent />
  }

  const headerRightContent = <ProjectViewHeaderActions tnMapping={tnMapping} />

  if (
    summaryQuery.isSuccess &&
    !summaryQuery.isPlaceholderData &&
    emptySummary
  ) {
    return (
      <>
        <DashboardHeader
          showLiveVisitors={false}
          rightContent={headerRightContent}
        />
        <NoCaptchaEvents filters={filters} />
      </>
    )
  }

  return (
    <>
      <DashboardHeader
        showLiveVisitors={false}
        rightContent={headerRightContent}
      />
      <div>
        <Filters className='mb-3' tnMapping={tnMapping} />
        <div className='relative overflow-hidden rounded-lg border border-gray-200 bg-white p-4 dark:border-slate-800/60 dark:bg-slate-900/25'>
          {isRefetching ? <RefetchIndicator /> : null}
          {summaryCardsRow}
          {isChartLoading ? (
            <ChartLoadingState className='mt-5 md:mt-0' />
          ) : timeseriesQuery.isLoadingError ? (
            <ChartErrorState onRetry={() => void timeseriesQuery.refetch()} />
          ) : chartData.x.length ? (
            <CaptchaChart
              chart={chartData}
              timeBucket={timeBucket}
              timeFormat={timeFormat}
              rotateXAxis={rotateXAxis}
              chartType={chartTypes.line}
              dataNames={dataNames}
            />
          ) : (
            <div className='h-80'>
              <PanelEmptyState message={t('project.noParamData')} />
            </div>
          )}
        </div>
        <div className='mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2'>
          {panels.map((panel) => (
            <BreakdownPanel
              key={panel.dimension}
              dataType='captcha'
              panelId={panel.dimension}
              name={panel.name}
              icon={panelIconMapping[panel.dimension]}
              subTabs={panel.subTabs}
              primaryMetric='events'
              rowMapper={rowMapper}
              capitalize={['device']}
            />
          ))}
        </div>
      </div>
    </>
  )
}

export default CaptchaView
