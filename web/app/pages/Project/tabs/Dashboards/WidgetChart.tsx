import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowsDownUpIcon,
} from '@phosphor-icons/react'
import cx from 'clsx'
import { arc, max, pie, sum, type PieArcDatum } from 'd3'
import { type CSSProperties, useState } from 'react'
import { useTranslation } from 'react-i18next'

import useSize from '~/hooks/useSize'
import { timeseriesColors } from '~/pages/Project/View/utils/timeseriesChart'

import SeriesChart from './SeriesChart'
import type { Chart, Metric } from './types'

export type Point = { label: string; value: number }
export interface WidgetChartProps {
  chart: Exclude<Chart, 'text'>
  title: string
  points: Point[]
  format: (value: number) => string
  previous?: number
  metric?: Metric
  dimensionLabel?: string
  metricLabel: string
}

const metricColors: Partial<Record<Metric, string>> = {
  pageviews: timeseriesColors.amber,
  session_duration: '#c945ed',
  bounce_rate: '#2ac4b3',
  ttfb: 'var(--color-sky-500)',
  dns: '#ec4319',
  tls: '#f27059',
  connection: '#f7a265',
  response: '#f5d376',
  render: '#709775',
  dom_load: '#a5e6ab',
  occurrences: '#f97316',
  affected_users: timeseriesColors.red,
  event_count: timeseriesColors.violet,
}

const Stat = ({
  points,
  previous,
  metric,
  metricLabel,
  format,
}: WidgetChartProps) => {
  const { t, i18n } = useTranslation()
  const value = points[0].value
  const display = format(value)
  const change = previous ? (value - previous) / Math.abs(previous) : null
  const improved =
    change !== null && (metric === 'bounce_rate' ? change < 0 : change > 0)
  const previousLabel = t('project.previousPeriod')

  return (
    <div className='@container flex size-full flex-col justify-center gap-1.5 tabular-nums'>
      <p
        title={`${metricLabel} ${display}`}
        style={{
          fontSize: `clamp(1rem, ${Math.min(16, 150 / display.length)}cqw, 2.25rem)`,
        }}
        className='truncate leading-tight font-semibold tracking-tight text-slate-900 dark:text-slate-100'
      >
        {display}
      </p>
      {previous !== undefined && (
        <div className='flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400'>
          {change !== null && (
            <span
              className={cx(
                'font-medium',
                change !== 0 &&
                  (improved
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'),
              )}
            >
              {change.toLocaleString(i18n.language, {
                style: 'percent',
                signDisplay: 'exceptZero',
                maximumFractionDigits: 1,
              })}
            </span>
          )}
          <span
            className='flex min-w-0 gap-1'
            title={`${previousLabel} ${format(previous)}`}
          >
            <span className='truncate'>{previousLabel}</span>
            <span className='shrink-0'>{format(previous)}</span>
          </span>
        </div>
      )}
    </div>
  )
}

const DataTable = ({
  points,
  format,
  title,
  dimensionLabel,
  metricLabel,
}: WidgetChartProps) => {
  const { t, i18n } = useTranslation()
  const [sort, setSort] = useState<{
    field: 'label' | 'value'
    ascending: boolean
  }>({ field: dimensionLabel ? 'value' : 'label', ascending: !dimensionLabel })
  const rows = points.map((point, index) => ({ ...point, index }))
  rows.sort((a, b) => {
    const diff =
      sort.field === 'value'
        ? a.value - b.value
        : dimensionLabel
          ? a.label.localeCompare(b.label, i18n.language, { numeric: true })
          : a.index - b.index
    return sort.ascending ? diff : -diff
  })

  return (
    <div className='h-full overflow-auto'>
      <table
        className='w-full table-fixed text-left text-sm text-slate-900 dark:text-slate-100'
        aria-label={title}
      >
        <thead className='sticky top-0 bg-white text-xs text-gray-500 dark:bg-slate-900 dark:text-gray-400'>
          <tr>
            {(['label', 'value'] as const).map((field) => {
              const active = sort.field === field
              const Icon = !active
                ? ArrowsDownUpIcon
                : sort.ascending
                  ? ArrowUpIcon
                  : ArrowDownIcon
              const label =
                field === 'label'
                  ? dimensionLabel || t('common.date')
                  : metricLabel
              return (
                <th
                  key={field}
                  scope='col'
                  className={field === 'value' ? 'w-2/5' : undefined}
                  aria-sort={
                    active
                      ? sort.ascending
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type='button'
                    title={label}
                    className={cx(
                      'flex w-full items-center gap-1 rounded-md py-2 font-medium hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-inset dark:hover:text-slate-100',
                      field === 'value' && 'justify-end',
                    )}
                    onClick={() =>
                      setSort({
                        field,
                        ascending: active ? !sort.ascending : field === 'label',
                      })
                    }
                  >
                    <span className='truncate'>{label}</span>
                    <Icon className='size-3.5 shrink-0' aria-hidden />
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody className='divide-y divide-gray-100 dark:divide-slate-800'>
          {rows.map(({ label, value, index }) => (
            <tr
              key={index}
              className='hover:bg-gray-50 dark:hover:bg-slate-800'
            >
              <td className='truncate py-2 pr-2' title={label}>
                {label}
              </td>
              <td className='text-right font-medium wrap-anywhere tabular-nums'>
                {format(value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const BarList = ({
  title,
  points,
  format,
  color,
}: WidgetChartProps & { color: string }) => {
  const peak = max(points, (p) => p.value) || 1
  return (
    <ol
      aria-label={title}
      className='h-full space-y-1 overflow-auto text-sm text-slate-900 dark:text-slate-100'
    >
      {points.map(({ label, value }, index) => (
        <li
          key={index}
          className='relative flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-gray-50 dark:hover:bg-slate-800'
        >
          <div
            className='panel-bar-rounded absolute inset-0 opacity-10 dark:opacity-20'
            style={
              {
                '--panel-bar-scale': value / peak,
                backgroundColor: color,
              } as CSSProperties
            }
          />
          <span className='relative truncate' title={label}>
            {label}
          </span>
          <span className='relative font-medium tabular-nums'>
            {format(value)}
          </span>
        </li>
      ))}
    </ol>
  )
}

const colors = [
  ...Object.values(timeseriesColors),
  '#0891b2',
  '#db2777',
  '#ea580c',
  '#ca8a04',
  '#7c2d12',
]
const donutArc = arc<PieArcDatum<Point>>()
  .innerRadius(70)
  .outerRadius(100)
  .cornerRadius(2)
const slices = pie<Point>()
  .value((p) => p.value)
  .sort(null)

const Donut = ({ points, title, format }: WidgetChartProps) => {
  const { t, i18n } = useTranslation()
  const [ref, { width, height }] = useSize()
  const [active, setActive] = useState(0)
  const total = sum(points, (p) => p.value)
  const percentFormatter = new Intl.NumberFormat(i18n.language, {
    style: 'percent',
    maximumFractionDigits: 1,
  })
  const percent = (value: number) =>
    percentFormatter.format(total ? value / total : 0)
  const stacked = width < 300 && height > 156
  const diameter = Math.min(
    280,
    width * (stacked ? 0.85 : 0.42),
    height * (stacked ? 0.5 : 1),
  )
  const hint = t('project.dashboards.shareShown')
  const selected = points[active] ? active : 0
  return (
    <div
      ref={ref}
      className={cx('flex size-full items-center gap-3', stacked && 'flex-col')}
    >
      <div
        className='relative shrink-0'
        style={{ width: diameter, height: diameter }}
        title={hint}
      >
        <svg viewBox='-101 -101 202 202' className='size-full' aria-hidden>
          <circle
            r='85'
            strokeWidth='30'
            fill='none'
            className='stroke-gray-100 dark:stroke-slate-800'
          />
          {slices(points).map((slice, index) => (
            <path
              key={index}
              d={donutArc(slice) ?? ''}
              fill={colors[index % colors.length]}
              strokeWidth='1.5'
              className={cx(
                'stroke-white motion-safe:transition-opacity dark:stroke-slate-900',
                index !== selected && 'opacity-70',
              )}
              onPointerEnter={() => setActive(index)}
              onPointerDown={() => setActive(index)}
            >
              <title>{`${slice.data.label} · ${format(slice.value)} · ${percent(slice.value)}`}</title>
            </path>
          ))}
        </svg>
        <div className='pointer-events-none absolute inset-0 flex flex-col items-center justify-center'>
          {diameter > 110 && (
            <span className='max-w-[56%] truncate text-xs text-gray-500 dark:text-gray-400'>
              {points[selected].label}
            </span>
          )}
          <span
            className='font-semibold tracking-tight text-slate-900 tabular-nums dark:text-slate-100'
            style={{ fontSize: Math.min(24, diameter * 0.14) }}
          >
            {percent(points[selected].value)}
          </span>
        </div>
      </div>
      <fieldset
        className='min-h-0 w-full min-w-0 flex-1 self-stretch overflow-auto'
        aria-label={title}
      >
        <p
          className={cx(
            'mb-1 text-xs text-gray-500 dark:text-gray-400',
            height < 130 && width < 300 && 'sr-only',
          )}
        >
          {hint}
        </p>
        {points.map(({ label, value }, index) => (
          <button
            key={index}
            type='button'
            title={`${label} · ${format(value)} · ${hint} ${percent(value)}`}
            aria-pressed={index === selected}
            onPointerEnter={() => setActive(index)}
            onFocus={() => setActive(index)}
            onClick={() => setActive(index)}
            className={cx(
              'flex w-full items-center gap-1.5 rounded-md p-1.5 text-left text-xs text-slate-900 focus-visible:ring-2 focus-visible:ring-inset dark:text-slate-100',
              selected === index && 'bg-gray-100 dark:bg-slate-800',
            )}
          >
            <span
              className='size-2 shrink-0 rounded-full'
              style={{ backgroundColor: colors[index % colors.length] }}
            />
            <span className='min-w-0 flex-1 truncate'>{label}</span>
            <span className='font-medium tabular-nums'>{format(value)}</span>
            <span className='sr-only'>{percent(value)}</span>
          </button>
        ))}
      </fieldset>
    </div>
  )
}

const WidgetChart = (props: WidgetChartProps) => {
  if (!props.points.length) return null
  const color =
    metricColors[props.metric ?? 'visitors'] || timeseriesColors.blue
  switch (props.chart) {
    case 'stat':
      return <Stat {...props} />
    case 'table':
      return <DataTable key={props.dimensionLabel} {...props} />
    case 'donut':
      return <Donut {...props} />
    case 'list':
      return <BarList {...props} color={color} />
    default:
      return <SeriesChart {...props} color={color} />
  }
}

export default WidgetChart
