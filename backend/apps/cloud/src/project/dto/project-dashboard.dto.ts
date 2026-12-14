import { BadRequestException } from '@nestjs/common'
import { ApiProperty } from '@nestjs/swagger'
import { IsUUID } from 'class-validator'
import { z } from 'zod'

import { V2_DIMENSIONS } from '../../analytics/v2/registry/dimensions'
import { V2_METRICS } from '../../analytics/v2/registry/metrics'
import { ProjectIdDto } from './project-id.dto'

export class ProjectDashboardIdDto extends ProjectIdDto {
  @ApiProperty()
  @IsUUID('4')
  readonly dashboardId: string
}

const name = z.string().trim().min(1).max(100)
const event = z.string().max(255)
const operand = z.enum(['visitors', 'pageviews', 'users', 'event_count'])

const filter = z.strictObject({
  dimension: z.string().min(1).max(50),
  operator: z.enum(['is', 'is_not', 'contains', 'contains_not']),
  value: z.string().max(512).nullable(),
})

const widget = z.strictObject({
  id: z.uuid(),
  title: name,
  x: z.int().min(0).max(9),
  y: z.int().min(0).max(200),
  w: z.int().min(3).max(12),
  h: z.int().min(2).max(10),
  chart: z.enum([
    'stat',
    'line',
    'area',
    'bar',
    'list',
    'donut',
    'table',
    'text',
  ]),
  metric: z.enum([
    'visitors',
    'pageviews',
    'users',
    'bounce_rate',
    'session_duration',
    'sessions',
    'load_time',
    'ttfb',
    'dns',
    'tls',
    'connection',
    'response',
    'render',
    'dom_load',
    'occurrences',
    'affected_users',
    'event_count',
    'event_sum',
    'event_avg',
    'ratio',
    'text',
  ]),
  dimension: z.string().min(1).max(50).optional(),
  limit: z.int().min(1).max(50).optional(),
  measure: z.enum(['median', 'average', 'p75', 'p95']).optional(),
  event: event.optional(),
  property: event.optional(),
  numerator: operand.optional(),
  denominator: operand.optional(),
  denominatorEvent: event.optional(),
  percent: z.boolean().optional(),
  text: z.string().max(2000).optional(),
  filters: z.array(filter).max(10).optional(),
})

type Widget = z.infer<typeof widget>

function isConfigured(card: Widget): boolean {
  const { chart, metric, dimension, event, denominatorEvent } = card
  if (chart === 'text' || metric === 'text') {
    return chart === 'text' && metric === 'text' && !!card.text?.trim()
  }

  const definition = V2_METRICS.find((item) => item.api === metric)
  const source = definition?.types[0] ?? 'traffic'
  const dimensions = V2_DIMENSIONS.filter(
    (item) => item.types.includes(source) && !item.breakdownOnly,
  )
  if (
    card.filters?.some(
      (filter) =>
        filter.dimension === 'event' ||
        !dimensions.some((item) => item.api === filter.dimension),
    )
  )
    return false
  if (metric === 'ratio') {
    return (
      chart === 'stat' &&
      !dimension &&
      !!card.numerator &&
      !!card.denominator &&
      (card.numerator === 'event_count' ? !!event?.trim() : !event) &&
      (card.denominator === 'event_count'
        ? !!denominatorEvent?.trim()
        : !denominatorEvent)
    )
  }
  if (metric === 'event_sum' || metric === 'event_avg') {
    return (
      chart === 'stat' &&
      !dimension &&
      !!card.property?.trim() &&
      !!event?.trim()
    )
  }
  if (
    metric === 'event_count' && dimension !== 'event' ? !event?.trim() : event
  )
    return false
  if (chart === 'stat')
    return !dimension && source === 'traffic' && metric !== 'sessions'
  if (!dimension) {
    return (
      !['list', 'donut'].includes(chart) &&
      !['users', 'sessions', 'load_time'].includes(metric)
    )
  }
  if (chart === 'line' || chart === 'area' || definition?.requiresSessionsJoin)
    return false
  if (dimension === 'event') return metric === 'event_count'
  if (chart === 'donut' && source === 'performance') return false
  return dimensions.some(
    (item) =>
      item.api === dimension &&
      !item.filterOnly &&
      (!item.virtual || metric === 'visitors'),
  )
}

function fitsGrid(widgets: Widget[]): boolean {
  for (const [index, a] of widgets.entries()) {
    if (a.x + a.w > 12) return false
    for (let i = 0; i < index; i++) {
      const b = widgets[i]
      const overlaps =
        a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
      if (a.id === b.id || overlaps) return false
    }
  }
  return true
}

const dashboard = z.strictObject({
  name,
  widgets: z
    .array(widget.refine(isConfigured, 'Invalid widget configuration'))
    .max(20)
    .refine(
      fitsGrid,
      'Widgets must have unique IDs and fit the grid without overlapping',
    ),
})

export type DashboardInput = z.infer<typeof dashboard>

export function parseDashboard(body: unknown): DashboardInput {
  const parsed = dashboard.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const path = ['dashboard', ...issue.path].join('.')
    throw new BadRequestException(`Invalid ${path}. ${issue.message}`)
  }
  return parsed.data
}
