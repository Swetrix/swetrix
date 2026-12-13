import { area, type ChartOptions } from 'billboard.js'
import dayjs from 'dayjs'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import type { BotScope, BotTrafficReport } from '~/api/api.server'
import { MainChart } from '~/pages/Project/View/components/MainChart'
import { getTimeseriesTooltip } from '~/pages/Project/View/utils/chartTooltip'
import {
  getTimeseriesAxes,
  getTimeseriesRegions,
  timeseriesColors,
} from '~/pages/Project/View/utils/timeseriesChart'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'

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
  const { period, timezone, timeFormat, rotateXAxis } = useViewProjectContext()
  const options = useMemo<ChartOptions>(() => {
    const series =
      scope === 'ai'
        ? ([
            {
              id: 'aiAnswer',
              label: t('project.bots.purposes.ai_answer'),
              color: timeseriesColors.blue,
            },
            {
              id: 'aiSearch',
              label: t('project.bots.purposes.ai_search'),
              color: timeseriesColors.amber,
            },
            {
              id: 'aiTraining',
              label: t('project.bots.purposes.ai_training'),
              color: timeseriesColors.violet,
            },
            {
              id: 'aiOther',
              label: t('project.bots.purposes.ai_other'),
              color: timeseriesColors.teal,
            },
          ] as const)
        : ([
            {
              id: 'allowed',
              label: t('project.bots.allowed'),
              color: timeseriesColors.green,
            },
            {
              id: 'blocked',
              label: t('project.bots.blocked'),
              color: timeseriesColors.red,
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
        regions: getTimeseriesRegions(
          chart.x,
          visible.map(({ id }) => id),
          period,
          timezone,
        ),
      },
      area: { linearGradient: true },
      point: {
        focus: { only: chart.x.length > 1, expand: { enabled: true, r: 4 } },
        pattern: ['circle'],
        r: 4,
      },
      axis: getTimeseriesAxes(timeBucket, timeFormat, rotateXAxis, [
        0,
        ...visible.flatMap(({ id }) => chart[id]),
      ]),
      transition: { duration: 0 },
      resize: { auto: true, timer: true },
      grid: { y: { show: true } },
      tooltip: getTimeseriesTooltip(
        timeBucket,
        timeFormat,
        new Intl.NumberFormat(i18n.language).format,
      ),
      legend: { item: { tile: { type: 'circle', width: 10, r: 3 } } },
    }
  }, [
    chart,
    scope,
    period,
    timezone,
    timeFormat,
    timeBucket,
    rotateXAxis,
    t,
    i18n.language,
  ])

  return (
    <MainChart
      chartId='bot-activity'
      options={options}
      className='mt-5 h-80 md:mt-0 [&_svg]:overflow-visible!'
    />
  )
}

export default BotActivityChart
