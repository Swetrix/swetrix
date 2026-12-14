import { useQuery } from '@tanstack/react-query'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import type { V2CommonParams } from '~/api/v2/types'
import { useV2CommonParams } from '~/hooks/v2/useV2Queries'
import { useViewProjectContext } from '../../View/ViewProject'
import { RefetchIndicator } from '../../View/v2/loading'
import Button from '~/ui/Button'
import countries from '~/utils/isoCountries'
import {
  reportQuery,
  summaryQuery,
  summaryReport,
  widgetFilters,
  type Report,
} from './reports'
import {
  hasRequiredData,
  isPropertyMetric,
  metricLabel,
  sourceFor,
} from './widgets'
import type { Widget } from './types'
import WidgetChart from './WidgetChart'

interface Props {
  widget: Widget
  tnMapping: Record<string, string>
}

interface ReportProps extends Props {
  pid: string
  common: V2CommonParams
}

function Display({
  widget,
  tnMapping,
  report,
  loading,
  error,
  retry,
}: Props & {
  report?: Report
  loading: boolean
  error: boolean
  retry: () => void
}) {
  const {
    t,
    i18n: { language },
  } = useTranslation('common')
  const { timezone, timeFormat, period } = useViewProjectContext()
  const { chart, metric, dimension, percent } = widget
  const message =
    'flex h-full flex-col items-center justify-center gap-1 text-center text-sm text-gray-500 dark:text-gray-400'
  if (error)
    return (
      <div className={message}>
        <span>{t('dashboard.failedToLoadTitle')}</span>
        <Button size='xs' variant='secondary' onClick={retry}>
          {t('project.refreshStats')}
        </Button>
      </div>
    )
  if (!report)
    return (
      <output
        aria-label={t('common.loading')}
        className='block h-full animate-pulse rounded-md bg-gray-100 dark:bg-slate-800'
      />
    )
  if (!report.points.length || chart === 'text')
    return <div className={message}>{t('project.noData')}</div>

  const isPercent = metric === 'bounce_rate' || (metric === 'ratio' && percent)
  const seconds =
    sourceFor(metric) === 'performance' || metric === 'session_duration'
  const formatter = new Intl.NumberFormat(language, {
    maximumFractionDigits: metric === 'ratio' && !percent ? 4 : 2,
    ...(seconds
      ? { style: 'unit', unit: 'second', unitDisplay: 'short' }
      : isPercent
        ? { style: 'percent' }
        : {}),
  })
  const bucket = report.timeBucket
  const dateFormatter =
    bucket &&
    new Intl.DateTimeFormat(language, {
      timeZone: timezone,
      ...(bucket === 'year'
        ? { year: 'numeric' }
        : bucket === 'month'
          ? { month: 'short', year: 'numeric' }
          : {
              month: 'short',
              day: 'numeric',
              ...(bucket === 'minute' || bucket === 'hour'
                ? {
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: timeFormat === '12-hour',
                  }
                : {}),
            }),
    })
  const points = report.points.map(({ label, value }) => {
    if (dateFormatter) label = dateFormatter.format(new Date(label))
    if (dimension === 'country' && label)
      label = countries.getName(label, language) || label
    if (!label && dimension)
      label = t(
        dimension === 'referrer' ? 'project.directNone' : 'common.notSet',
      )
    return { label, value }
  })
  return (
    <div className='relative h-full'>
      {loading ? <RefetchIndicator /> : null}
      <WidgetChart
        chart={chart}
        metric={metric}
        title={widget.title}
        points={points}
        previous={period === 'all' ? undefined : report.previous}
        dimensionLabel={dimension ? tnMapping[dimension] : undefined}
        metricLabel={metricLabel(metric, t)}
        format={(value) => formatter.format(isPercent ? value / 100 : value)}
      />
    </div>
  )
}

function Stat(props: ReportProps) {
  const { widget, pid, common } = props
  const ratio = widget.metric === 'ratio'
  const numerator = useQuery(summaryQuery(pid, common, widget.event))
  const denominator = useQuery({
    ...summaryQuery(pid, common, widget.denominatorEvent),
    enabled: ratio,
  })
  return (
    <Display
      {...props}
      report={
        numerator.data && (!ratio || denominator.data)
          ? summaryReport(widget, numerator.data.data, denominator.data?.data)
          : undefined
      }
      loading={numerator.isFetching || (ratio && denominator.isFetching)}
      error={numerator.isError || (ratio && denominator.isError)}
      retry={() => {
        void numerator.refetch()
        if (ratio && widget.event !== widget.denominatorEvent)
          void denominator.refetch()
      }}
    />
  )
}

function DataChart(props: ReportProps) {
  const { widget, pid, common } = props
  const { timeBucket } = useViewProjectContext()
  const query = useQuery(reportQuery(pid, common, timeBucket, widget))
  return (
    <Display
      {...props}
      report={query.data}
      loading={query.isFetching}
      error={query.isError}
      retry={() => void query.refetch()}
    />
  )
}

function WidgetContent({ widget, tnMapping }: Props) {
  const { t } = useTranslation('common')
  const { pid, common } = useV2CommonParams(sourceFor(widget.metric))
  if (widget.chart === 'text')
    return (
      <div className='h-full overflow-auto text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-gray-700 dark:text-gray-200'>
        {widget.text}
      </div>
    )
  if (!hasRequiredData(widget))
    return (
      <div className='flex h-full items-center justify-center text-sm text-gray-500'>
        {t('project.dashboards.completeFields')}
      </div>
    )
  const params = {
    ...common,
    filters: widgetFilters(widget, common.filters || []),
  }
  const Component =
    widget.chart === 'stat' && !isPropertyMetric(widget.metric)
      ? Stat
      : DataChart
  return (
    <Component
      widget={widget}
      pid={pid}
      common={params}
      tnMapping={tnMapping}
    />
  )
}

export default memo(WidgetContent)
