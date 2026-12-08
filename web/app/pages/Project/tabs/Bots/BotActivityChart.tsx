import { area, type ChartOptions } from 'billboard.js'
import { timeFormat as formatTime } from 'd3'
import dayjs from 'dayjs'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import type { BotScope, BotTrafficReport } from '~/api/api.server'
import {
  tbsFormatMapper,
  tbsFormatMapper24h,
  tbsFormatMapperTooltip,
  tbsFormatMapperTooltip24h,
} from '~/lib/constants'
import { MainChart } from '~/pages/Project/View/components/MainChart'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'
import { nFormatter } from '~/utils/generic'

const BotActivityChart = ({
  chart,
  timeBucket,
  scope,
}: {
  chart: BotTrafficReport['chart']
  timeBucket: string
  scope: BotScope
}) => {
  const { t, i18n } = useTranslation('common')
  const { timeFormat, rotateXAxis } = useViewProjectContext()
  const options = useMemo<ChartOptions>(() => {
    const fullDay = timeFormat === '24-hour'
    const tickFormat = (fullDay ? tbsFormatMapper24h : tbsFormatMapper)[
      timeBucket
    ]
    const titleFormat = (
      fullDay ? tbsFormatMapperTooltip24h : tbsFormatMapperTooltip
    )[timeBucket]
    const series =
      scope === 'ai'
        ? ([
            {
              id: 'aiAnswer',
              label: t('project.bots.purposes.ai_answer'),
              color: '#7c3aed',
            },
            {
              id: 'aiSearch',
              label: t('project.bots.purposes.ai_search'),
              color: '#2563eb',
            },
            {
              id: 'aiTraining',
              label: t('project.bots.purposes.ai_training'),
              color: '#d97706',
            },
            {
              id: 'aiOther',
              label: t('project.bots.purposes.ai_other'),
              color: '#0d9488',
            },
          ] as const)
        : ([
            {
              id: 'allowed',
              label: t('project.bots.allowed'),
              color: '#2563eb',
            },
            {
              id: 'blocked',
              label: t('project.bots.blocked'),
              color: '#e11d48',
            },
          ] as const)
    const visible = series.filter(({ id }) =>
      scope === 'ai'
        ? chart[id].some((value) => value > 0)
        : scope === 'all' || id === 'blocked',
    )
    return {
      data: {
        x: 'x',
        columns: [
          ['x', ...chart.x.map((x) => dayjs(x).toDate())],
          ...visible.map(({ id }) => [id, ...chart[id]]),
        ],
        names: Object.fromEntries(visible.map(({ id, label }) => [id, label])),
        colors: Object.fromEntries(visible.map(({ id, color }) => [id, color])),
        type: area(),
      },
      area: { zerobased: true, linearGradient: true },
      point: { focus: { only: chart.x.length > 1 }, r: 3 },
      axis: {
        x: {
          type: 'timeseries',
          tick: {
            format: tickFormat,
            rotate: rotateXAxis ? 45 : 0,
            culling: { max: rotateXAxis ? 5 : 10 },
          },
        },
        y: {
          min: 0,
          padding: { bottom: 0 },
          tick: {
            format: (value: number) =>
              Number.isInteger(value) ? nFormatter(value, 1) : '',
          },
        },
      },
      grid: { y: { show: true } },
      tooltip: {
        format: {
          title: (x) => formatTime(titleFormat)(x),
          value: (value) => Number(value).toLocaleString(i18n.language),
        },
      },
      legend: { item: { tile: { type: 'circle', r: 4 } } },
    }
  }, [chart, scope, timeFormat, timeBucket, rotateXAxis, t, i18n.language])

  return (
    <MainChart
      chartId='bot-activity'
      options={options}
      className='h-64 sm:h-72'
    />
  )
}

export default BotActivityChart
