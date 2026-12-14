import type { TFunction } from 'i18next'
import { randomUUID } from '~/utils/randomUUID'
import { VALID_DIMENSIONS_BY_TYPE } from '~/lib/v2Dimensions'
import {
  errorMetrics,
  performanceMetrics,
  type Chart,
  type Metric,
  type Widget,
} from './types'

export const sourceFor = (metric: Metric) => {
  if (performanceMetrics.some((m) => m === metric)) return 'performance'
  if (errorMetrics.some((m) => m === metric)) return 'errors'
  return 'traffic'
}

export const metricLabel = (metric: Metric, t: TFunction) => {
  const keys: Record<Metric, string> = {
    visitors: 'project.visitors',
    pageviews: 'project.pageviews',
    users: 'dashboard.users',
    sessions: 'dashboard.sessions',
    bounce_rate: 'dashboard.bounceRate',
    session_duration: 'dashboard.sessionDuration',
    load_time: 'project.loadTime',
    ttfb: 'dashboard.ttfb',
    dns: 'dashboard.dns',
    tls: 'dashboard.tls',
    connection: 'dashboard.conn',
    response: 'dashboard.response',
    render: 'dashboard.render',
    dom_load: 'dashboard.domLoad',
    occurrences: 'project.dashboards.occurrences',
    affected_users: 'project.affectedUsers',
    event_count: 'project.dashboards.eventCount',
    event_sum: 'project.dashboards.eventSum',
    event_avg: 'project.dashboards.eventAvg',
    ratio: 'project.dashboards.ratio',
    text: 'project.dashboards.charts.text',
  }
  return t(keys[metric])
}

export const filterDimensions = (metric: Metric) =>
  VALID_DIMENSIONS_BY_TYPE[sourceFor(metric)].filter(
    (d) =>
      !['event', 'event_metadata', 'page_property', 'referrer_name'].includes(
        d,
      ),
  )

export function breakdownDimensions(metric: Metric) {
  if (
    [
      'text',
      'bounce_rate',
      'session_duration',
      'event_sum',
      'event_avg',
      'ratio',
    ].includes(metric)
  )
    return []
  const dimensions = filterDimensions(metric).filter(
    (d) =>
      !d.startsWith('error_') &&
      (metric === 'visitors' || !['entry_page', 'exit_page'].includes(d)),
  )
  return metric === 'event_count' ? ['event', ...dimensions] : dimensions
}

export const supportsTrend = (metric: Metric) =>
  ![
    'sessions',
    'load_time',
    'users',
    'event_sum',
    'event_avg',
    'ratio',
    'text',
  ].includes(metric)

export function chartChoices(metric: Metric): Chart[] {
  if (metric === 'text') return ['text']
  const charts: Chart[] = []
  if (sourceFor(metric) === 'traffic' && metric !== 'sessions')
    charts.push('stat')
  if (supportsTrend(metric)) charts.push('line', 'area')
  const breakdown = breakdownDimensions(metric).length > 0
  if (breakdown || supportsTrend(metric)) charts.push('bar')
  if (breakdown) {
    charts.push('list')
    if (sourceFor(metric) !== 'performance') charts.push('donut')
  }
  if (breakdown || supportsTrend(metric)) charts.push('table')
  return charts
}

export function groupsFor(metric: Metric, chart: Chart) {
  if (!['bar', 'table', 'list', 'donut'].includes(chart)) return []
  const dims = breakdownDimensions(metric)
  if ((chart === 'bar' || chart === 'table') && supportsTrend(metric))
    return ['', ...dims]
  return dims
}

export const needsEvent = (widget: Widget) =>
  (widget.metric === 'event_count' && widget.dimension !== 'event') ||
  (widget.metric === 'ratio' && widget.numerator === 'event_count') ||
  isPropertyMetric(widget.metric)

export const isPropertyMetric = (metric: Metric) =>
  metric === 'event_sum' || metric === 'event_avg'

export function configureWidget(input: Widget): Widget {
  const { id, x, y, w, h, title, metric } = input
  const choices = chartChoices(metric)
  const chart = choices.includes(input.chart) ? input.chart : choices[0]
  const widget: Widget = { id, x, y, w, h, title, chart, metric }
  if (chart === 'text') return { ...widget, text: input.text || '' }
  const groups = groupsFor(metric, chart)
  const dimension = groups.includes(input.dimension || '')
    ? input.dimension
    : groups[0]
  if (dimension) {
    widget.dimension = dimension
    widget.limit = input.limit || 10
  }
  if (sourceFor(metric) === 'performance')
    widget.measure = input.measure || 'median'
  if (metric === 'ratio') {
    widget.numerator = input.numerator || 'pageviews'
    widget.denominator = input.denominator || 'visitors'
    widget.percent = input.percent ?? false
    if (widget.denominator === 'event_count')
      widget.denominatorEvent = input.denominatorEvent || ''
  }
  if (needsEvent(widget)) widget.event = input.event || ''
  if (isPropertyMetric(metric)) widget.property = input.property || ''
  const valid = filterDimensions(metric)
  if (input.filters?.length)
    widget.filters = input.filters.filter((f) => valid.includes(f.dimension))
  return widget
}

export const hasRequiredData = (widget: Widget) =>
  (!needsEvent(widget) || !!widget.event?.trim()) &&
  (widget.denominator !== 'event_count' || !!widget.denominatorEvent?.trim()) &&
  (!isPropertyMetric(widget.metric) || !!widget.property?.trim()) &&
  (widget.chart !== 'text' || !!widget.text?.trim())

export function defaultTitle(
  widget: Widget,
  tnMapping: Record<string, string>,
  t: TFunction,
) {
  const metric = metricLabel(widget.metric, t)
  if (widget.metric === 'ratio') {
    const numerator =
      widget.event || metricLabel(widget.numerator || 'pageviews', t)
    const denominator =
      widget.denominatorEvent ||
      metricLabel(widget.denominator || 'visitors', t)
    return `${numerator} / ${denominator}`
  }
  const label = isPropertyMetric(widget.metric)
    ? [widget.event, widget.property, metric].filter(Boolean).join(' · ')
    : widget.event || metric
  if (widget.dimension === 'event') return t('project.customEvents')
  return widget.dimension
    ? t('project.dashboards.groupTitle', {
        metric: label,
        dimension: tnMapping[widget.dimension],
      })
    : label
}

export const newWidget = (): Widget => ({
  id: randomUUID(),
  x: 0,
  y: 0,
  w: 6,
  h: 4,
  title: '',
  chart: 'line',
  metric: 'visitors',
})

export const templates = ['blank', 'overview', 'acquisition', 'health'] as const
export type Template = (typeof templates)[number]

export function templateWidgets(
  template: Template,
  tnMapping: Record<string, string>,
  t: TFunction,
) {
  const card = (
    metric: Metric,
    chart: Chart,
    x: number,
    y: number,
    w: number,
    h: number,
    dimension?: string,
  ) => {
    const widget = configureWidget({
      ...newWidget(),
      metric,
      chart,
      x,
      y,
      w,
      h,
      dimension,
    })
    return {
      ...widget,
      title: defaultTitle(widget, tnMapping, t).slice(0, 100),
    }
  }
  switch (template) {
    case 'blank':
      return []
    case 'overview':
      return [
        card('visitors', 'stat', 0, 0, 3, 2),
        card('pageviews', 'stat', 3, 0, 3, 2),
        card('bounce_rate', 'stat', 6, 0, 3, 2),
        card('session_duration', 'stat', 9, 0, 3, 2),
        card('visitors', 'area', 0, 2, 8, 4),
        card('visitors', 'donut', 8, 2, 4, 4, 'device'),
        card('pageviews', 'list', 0, 6, 6, 4, 'page'),
        card('visitors', 'table', 6, 6, 6, 4, 'country'),
      ]
    case 'acquisition':
      return [
        card('visitors', 'line', 0, 0, 7, 4),
        card('visitors', 'list', 7, 0, 5, 4, 'referrer'),
        card('visitors', 'table', 0, 4, 6, 4, 'entry_page'),
        card('visitors', 'bar', 6, 4, 6, 4, 'utm_source'),
        card('event_count', 'list', 0, 8, 6, 4, 'event'),
        card('visitors', 'table', 6, 8, 6, 4, 'utm_campaign'),
      ]
    case 'health':
      return [
        card('ttfb', 'area', 0, 0, 6, 4),
        card('load_time', 'list', 6, 0, 6, 4, 'page'),
        card('occurrences', 'bar', 0, 4, 6, 4),
        card('affected_users', 'table', 6, 4, 6, 4, 'browser'),
      ]
  }
}
