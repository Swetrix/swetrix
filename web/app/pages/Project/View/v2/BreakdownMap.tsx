import { Suspense, lazy, useMemo } from 'react'
import { useNavigate } from 'react-router'

import { useBreakdownQuery } from '~/hooks/v2/useV2Queries'
import { MapLoader } from '~/pages/Project/View/components/MapLoader'
import { PanelErrorState } from '~/pages/Project/View/Panels'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'

import { mapBreakdownRows } from './adapters'
import { RefetchIndicator } from './loading'

const InteractiveMap = lazy(
  () => import('~/pages/Project/View/components/InteractiveMap'),
)

const MAP_CLICK_TYPE_TO_DIMENSION = { cc: 'country', rg: 'region' } as const

const mapMetrics = {
  traffic: 'visitors',
  performance: 'load_time',
  errors: 'occurrences',
}

interface BreakdownMapProps {
  dataType: keyof typeof mapMetrics
  eid?: string
  measure?: string
  isFullscreen?: boolean
}

export const BreakdownMap = ({
  dataType,
  eid,
  measure,
  isFullscreen,
}: BreakdownMapProps) => {
  const navigate = useNavigate()
  const { getFilterLink, setIsMapFullscreen } = useViewProjectContext()

  const metric = mapMetrics[dataType]
  const params = {
    measure,
    eid,
    metrics: [metric],
    limit: 100,
    sort: `${metric}:desc`,
  }
  const countryQuery = useBreakdownQuery(dataType, {
    ...params,
    dimension: 'country',
  })
  const regionQuery = useBreakdownQuery(dataType, {
    ...params,
    dimension: 'region',
  })

  const countryData = useMemo(
    () => mapBreakdownRows(countryQuery.data?.data, metric),
    [countryQuery.data, metric],
  )
  const regionData = useMemo(
    () => mapBreakdownRows(regionQuery.data?.data, metric),
    [regionQuery.data, metric],
  )
  const total = useMemo(
    () => countryData.reduce((acc, curr) => acc + curr.count, 0),
    [countryData],
  )

  if (countryQuery.isLoadingError || regionQuery.isLoadingError) {
    return (
      <PanelErrorState
        onRetry={() => {
          if (countryQuery.isLoadingError) void countryQuery.refetch()
          if (regionQuery.isLoadingError) void regionQuery.refetch()
        }}
      />
    )
  }

  if (countryQuery.isPending) {
    return <MapLoader />
  }

  return (
    <Suspense fallback={<MapLoader />}>
      {countryQuery.isRefetching || regionQuery.isFetching ? (
        <RefetchIndicator />
      ) : null}
      <InteractiveMap
        data={countryData}
        regionData={regionData}
        total={total}
        onClick={(mapType, key) => {
          navigate(getFilterLink(MAP_CLICK_TYPE_TO_DIMENSION[mapType], key))
        }}
        onFullscreenToggle={
          dataType === 'errors' ? undefined : setIsMapFullscreen
        }
        isFullscreen={isFullscreen}
      />
    </Suspense>
  )
}
