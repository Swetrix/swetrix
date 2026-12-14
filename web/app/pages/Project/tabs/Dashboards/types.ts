import type { V2Filter } from '~/api/v2/types'

export const trafficMetrics = [
  'visitors',
  'pageviews',
  'users',
  'bounce_rate',
  'session_duration',
  'sessions',
] as const
export const performanceMetrics = [
  'load_time',
  'ttfb',
  'dns',
  'tls',
  'connection',
  'response',
  'render',
  'dom_load',
] as const
export const errorMetrics = ['occurrences', 'affected_users'] as const
export const customMetrics = [
  'event_count',
  'event_sum',
  'event_avg',
  'ratio',
] as const
export const operands = [
  'pageviews',
  'visitors',
  'users',
  'event_count',
] as const
export const measures = ['median', 'average', 'p75', 'p95'] as const
export const charts = [
  'stat',
  'line',
  'area',
  'bar',
  'list',
  'donut',
  'table',
  'text',
] as const
export const maxWidgets = 20

export type Metric =
  | (
      | typeof trafficMetrics
      | typeof performanceMetrics
      | typeof errorMetrics
      | typeof customMetrics
    )[number]
  | 'text'
export type Operand = (typeof operands)[number]
export type Chart = (typeof charts)[number]

export interface Widget {
  id: string
  title: string
  x: number
  y: number
  w: number
  h: number
  chart: Chart
  metric: Metric
  dimension?: string
  limit?: number
  measure?: (typeof measures)[number]
  event?: string
  property?: string
  numerator?: Operand
  denominator?: Operand
  denominatorEvent?: string
  percent?: boolean
  text?: string
  filters?: V2Filter[]
}

export interface Dashboard {
  id: string
  name: string
  widgets: Widget[]
}
