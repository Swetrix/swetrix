import type { ChartOptions } from 'billboard.js'
import { timeFormat as formatTime } from 'd3'
import dayjs from 'dayjs'
import timezonePlugin from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'

import {
  TimeFormat,
  tbsFormatMapper,
  tbsFormatMapper24h,
} from '~/lib/constants'
import { nFormatter } from '~/utils/generic'

dayjs.extend(utc)
dayjs.extend(timezonePlugin)

export const timeseriesColors = {
  blue: '#2563EB',
  amber: '#D97706',
  violet: '#7C3AED',
  teal: '#0D9488',
  green: '#16A34A',
  red: '#DC2626',
}

export const noRegionPeriods = ['custom', 'yesterday']

export const calculateOptimalTicks = (
  data: number[],
  targetCount: number = 6,
): number[] => {
  const min = Math.min(...data.filter((n) => n !== undefined && n !== null))
  const max = Math.max(...data.filter((n) => n !== undefined && n !== null))

  if (min === max) {
    return max === 0 ? [0, 1] : [0, max * 1.2]
  }

  const upperBound = Math.ceil(max * 1.2)

  const roughStep = upperBound / (targetCount - 1)

  let niceStep: number
  if (roughStep <= 1) {
    niceStep = 1
  } else if (roughStep <= 2) {
    niceStep = 2
  } else if (roughStep <= 5) {
    niceStep = 5
  } else if (roughStep <= 10) {
    niceStep = 10
  } else if (roughStep <= 20) {
    niceStep = 20
  } else if (roughStep <= 25) {
    niceStep = 25
  } else if (roughStep <= 50) {
    niceStep = 50
  } else {
    // For larger numbers, round to nearest 10^n or 5*10^n
    const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)))
    const normalized = roughStep / magnitude
    if (normalized <= 2) {
      niceStep = 2 * magnitude
    } else if (normalized <= 5) {
      niceStep = 5 * magnitude
    } else {
      niceStep = 10 * magnitude
    }
  }

  const ticks: number[] = []
  for (let i = 0; i <= upperBound; i += niceStep) {
    ticks.push(i)
  }

  if (ticks[ticks.length - 1] < max) {
    ticks.push(ticks[ticks.length - 1] + niceStep)
  }

  return ticks
}

export function getTimeseriesAxes(
  timeBucket: string,
  timeFormat: string,
  rotateXAxis: boolean,
  values: number[],
): NonNullable<ChartOptions['axis']> {
  const use24HourTime = timeFormat === TimeFormat['24-hour']
  const formats = use24HourTime ? tbsFormatMapper24h : tbsFormatMapper

  return {
    x: {
      type: 'timeseries',
      clipPath: false,
      localtime: use24HourTime,
      tick: {
        fit: true,
        rotate: rotateXAxis ? 45 : 0,
        format: formatTime(formats[timeBucket]),
      },
    },
    y: {
      show: true,
      inner: true,
      tick: {
        format: (value: number) => nFormatter(value, 1),
        values: values.length ? calculateOptimalTicks(values) : undefined,
      },
    },
  }
}

export function getTimeseriesRegions(
  dates: string[],
  series: string[],
  period?: string,
  timezone?: string,
): NonNullable<ChartOptions['data']>['regions'] {
  if (dates.length < 2 || (period && noRegionPeriods.includes(period))) {
    return undefined
  }

  let index = dates.length - 2
  if (period === 'today' && timezone) {
    const now = dayjs(dayjs().tz(timezone).format('YYYY-MM-DD HH:mm:ss'))
    const nextBucket = dates.findIndex((date) => dayjs(date).isAfter(now))
    if (nextBucket > 0) index = Math.max(0, nextBucket - 2)
  }

  const region = {
    start: dayjs(dates[index]).valueOf(),
    style: { dasharray: '6 2' },
  }
  return Object.fromEntries(series.map((id) => [id, [region]]))
}
