import {
  getBreakdown,
  getCustomEvents,
  getCustomMetrics,
  getSummary,
  getTimeseries,
} from '~/api/v2/endpoints'
import type {
  V2CommonParams,
  V2Filter,
  TrafficSummaryData,
} from '~/api/v2/types'
import type { Widget } from './types'
import { filterDimensions, isPropertyMetric, sourceFor } from './widgets'

export type Report = {
  points: { label: string; value: number }[]
  previous?: number
  timeBucket?: string
}

export function widgetFilters(widget: Widget, global: V2Filter[]) {
  const filters = widget.filters || []
  const supported = filterDimensions(widget.metric)
  const inherited = global.filter(
    (f) =>
      supported.includes(f.dimension) &&
      !filters.some((w) => w.dimension === f.dimension),
  )
  return [...inherited, ...filters]
}

function withEvent(common: V2CommonParams, event?: string): V2CommonParams {
  if (!event) return common
  return {
    ...common,
    filters: [
      ...(common.filters || []),
      { dimension: 'event', operator: 'is', value: event },
    ],
  }
}

export function summaryQuery(
  pid: string,
  common: V2CommonParams,
  event?: string,
) {
  const params = withEvent(common, event)
  return {
    queryKey: ['v2', pid, 'traffic', 'summary', params],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getSummary(pid, 'traffic', params, signal),
  }
}

export function summaryReport(
  widget: Widget,
  top: TrafficSummaryData,
  bottom?: TrafficSummaryData,
): Report {
  const metric = widget.metric === 'ratio' ? widget.numerator : widget.metric
  const valueFor = (period: 'current' | 'previous') => {
    const numerator =
      top[period][
        metric === 'event_count'
          ? 'pageviews'
          : (metric as keyof TrafficSummaryData['current'])
      ]
    if (widget.metric !== 'ratio' || numerator == null) return numerator
    const denominator = widget.denominator
    const divisor =
      denominator &&
      bottom?.[period][
        denominator === 'event_count' ? 'pageviews' : denominator
      ]
    return divisor
      ? (numerator / divisor) * (widget.percent ? 100 : 1)
      : undefined
  }
  const current = valueFor('current')
  return {
    points: current == null ? [] : [{ label: '', value: current }],
    previous: valueFor('previous') ?? undefined,
  }
}

export function reportQuery(
  pid: string,
  common: V2CommonParams,
  timeBucket: string,
  widget: Widget,
) {
  const { metric, dimension, event, property, measure, limit } = widget
  const source = sourceFor(metric)
  const request = (
    endpoint: string,
    params: object,
    load: (signal: AbortSignal) => Promise<Report>,
  ) => ({
    queryKey: ['v2', pid, 'dashboards', source, endpoint, params],
    queryFn: ({ signal }: { signal: AbortSignal }) => load(signal),
  })
  if (isPropertyMetric(metric)) {
    const metrics = JSON.stringify([
      { customEventName: event, metricKey: property, metaValueType: 'float' },
    ])
    const params = { ...common, metrics }
    const field = metric === 'event_sum' ? 'sum' : 'avg'
    return request(metric, params, async (signal) => {
      const { data } = await getCustomMetrics(pid, params, signal)
      return {
        points: data.length
          ? [{ label: '', value: data[0].current[field] }]
          : [],
        previous: data[0]?.previous[field],
      }
    })
  }
  if (dimension === 'event') {
    const params = { ...common, limit }
    return request('custom-events', params, async (signal) => {
      const { data } = await getCustomEvents(pid, params, signal)
      return {
        points: data.map((row) => ({ label: row.event, value: row.count })),
      }
    })
  }
  const field = metric === 'event_count' ? 'pageviews' : metric
  const base = { ...withEvent(common, event), metrics: [field], measure }
  if (dimension) {
    const params = { ...base, dimension, limit }
    return request('breakdown', params, async (signal) => {
      const { data } = await getBreakdown(pid, source, params, signal)
      return {
        points: data.map((row) => {
          const prefix = row.browser || row.os
          const name = [prefix, row.value].filter(Boolean).join(' ')
          return {
            label: row.country ? [name, row.country].join(', ') : name,
            value: Number(row[field]),
          }
        }),
      }
    })
  }
  const params = { ...base, timeBucket }
  return request('timeseries', params, async (signal) => {
    const { data, meta } = await getTimeseries(pid, source, params, signal)
    return {
      points: data.flatMap((row) =>
        row[field] == null
          ? []
          : [{ label: row.timestamp, value: Number(row[field]) }],
      ),
      timeBucket: meta.timeBucket || timeBucket,
    }
  })
}
