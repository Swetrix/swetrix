import { useMemo, useState } from 'react'
import { LinkProps } from 'react-router'

import { V2DataType } from '~/api/v2/types'
import { useBreakdownDetailsQuery } from '~/hooks/v2/useV2Queries'
import { useInViewOnce } from '~/hooks/useInViewOnce'
import { Entry } from '~/lib/models/Entry'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'
import { Text } from '~/ui/Text'
import { getItem, setItem } from '~/utils/localstorage'

import {
  Panel,
  PanelContainer,
  PanelErrorState,
  type PanelProps,
} from '../Panels'
import { groupVersionRows, mapBreakdownRows } from './adapters'

export interface BreakdownSubTab {
  id: string
  label: string
  dimension?: string
  primaryMetric?: string
  metrics?: string[]
  valuesHeaderName?: string
  disableRowClick?: boolean
  emptyMessage?: string
  detailsExtraColumns?: PanelProps['detailsExtraColumns']
  render?: () => React.ReactNode
  versionsDimension?: 'browser_version' | 'os_version'
  versionsParentField?: 'browser' | 'os'
}

interface BreakdownPanelProps {
  enabled?: boolean
  eid?: string
  dataType: V2DataType
  panelId: string
  name: string
  icon: React.ReactNode
  subTabs: (BreakdownSubTab | BreakdownSubTab[])[]
  primaryMetric?: string
  metrics?: string[]
  measure?: string
  sort?: string
  rowMapper?: (entry: Entry, subTabId: string) => React.ReactNode
  valueMapper?: (value: number, subTabId: string) => number
  transformEntries?: (entries: Entry[], subTabId: string) => Entry[]
  capitalize?: string[]
  getFilterLink?: (
    dimension: string,
    value: string | null,
    subTabId: string,
  ) => LinkProps['to']
  getVersionFilterLink?: (
    parent: string | null,
    version: string | null,
    subTabId: string,
  ) => LinkProps['to'] | string
  valuesHeaderName?: string
  highlightColour?: 'blue' | 'red' | 'orange'
  onActiveSubTabChange?: (subTabId: string) => void
  detailsExtraColumns?: PanelProps['detailsExtraColumns']
  rowTooltipRenderer?: PanelProps['rowTooltipRenderer']
  rowTooltipFollowCursor?: boolean
  hidePercentageInDetails?: boolean
  disableRowClick?: boolean
}

const subTabStorageKey = (dataType: string, panelId: string) =>
  `v2PanelTab:${dataType}:${panelId}`

export const BreakdownPanel = ({
  enabled = true,
  eid,
  dataType,
  panelId,
  name,
  icon,
  subTabs,
  primaryMetric = 'visitors',
  metrics,
  measure,
  sort,
  rowMapper,
  valueMapper,
  transformEntries,
  capitalize,
  getFilterLink: getFilterLinkProp,
  getVersionFilterLink,
  valuesHeaderName,
  highlightColour,
  onActiveSubTabChange,
  detailsExtraColumns,
  rowTooltipRenderer,
  rowTooltipFollowCursor,
  hidePercentageInDetails,
  disableRowClick,
}: BreakdownPanelProps) => {
  const { getFilterLink: getFilterLinkContext } = useViewProjectContext()
  const { ref, hasBeenInView } = useInViewOnce()

  const flatSubTabs = useMemo(() => subTabs.flat(), [subTabs])

  const [activeSubTabId, setActiveSubTabId] = useState<string>(() => {
    const stored = getItem(subTabStorageKey(dataType, panelId))
    if (stored && flatSubTabs.some((tab) => tab.id === stored)) {
      return stored as string
    }
    return flatSubTabs[0].id
  })

  const activeSubTab =
    flatSubTabs.find((tab) => tab.id === activeSubTabId) || flatSubTabs[0]

  const onSubTabChange = (tabId: string) => {
    setActiveSubTabId(tabId)
    setItem(subTabStorageKey(dataType, panelId), tabId)
    onActiveSubTabChange?.(tabId)
  }

  const isSentinel = !activeSubTab.dimension

  const resolvedPrimaryMetric = activeSubTab.primaryMetric ?? primaryMetric
  const resolvedMetrics = activeSubTab.metrics ?? metrics
  const resolvedSort = activeSubTab.primaryMetric
    ? `${resolvedPrimaryMetric}:desc`
    : (sort ?? `${primaryMetric}:desc`)

  const query = useBreakdownDetailsQuery(dataType, {
    eid,
    dimension: activeSubTab.dimension || '',
    metrics: resolvedMetrics,
    measure,
    sort: resolvedSort,
    enabled: enabled && hasBeenInView && !isSentinel,
  })

  const versionsQuery = useBreakdownDetailsQuery(dataType, {
    eid,
    dimension: activeSubTab.versionsDimension || '',
    metrics: resolvedMetrics,
    measure,
    sort: resolvedSort,
    enabled:
      enabled && hasBeenInView && Boolean(activeSubTab.versionsDimension),
  })

  const entries = useMemo(() => {
    const mapped = mapBreakdownRows(
      query.data?.pages.flatMap((page) => page.data),
      resolvedPrimaryMetric,
      resolvedMetrics,
    )
    return transformEntries ? transformEntries(mapped, activeSubTabId) : mapped
  }, [
    query.data,
    resolvedPrimaryMetric,
    resolvedMetrics,
    transformEntries,
    activeSubTabId,
  ])

  const versionData = useMemo(() => {
    if (!activeSubTab.versionsDimension || !versionsQuery.data) {
      return undefined
    }

    return groupVersionRows(
      versionsQuery.data.pages.flatMap((page) => page.data),
      activeSubTab.versionsParentField || 'browser',
      primaryMetric,
    )
  }, [activeSubTab, versionsQuery.data, primaryMetric])

  const containerTabs = subTabs.map((tab) =>
    Array.isArray(tab)
      ? tab.map(({ id, label }) => ({ id, label }))
      : { id: tab.id, label: tab.label },
  )

  if (isSentinel) {
    return (
      <div ref={ref} className='min-w-0'>
        <PanelContainer
          name={name}
          icon={icon}
          type={activeSubTabId}
          tabs={containerTabs}
          onTabChange={onSubTabChange}
          activeTabId={activeSubTabId}
          isLoading={!enabled || !hasBeenInView}
        >
          {enabled && hasBeenInView ? activeSubTab.render?.() : null}
        </PanelContainer>
      </div>
    )
  }

  const isLoading =
    !enabled || query.isPending || (query.isPlaceholderData && !entries.length)

  return (
    <div ref={ref} className='min-w-0'>
      <Panel
        key={activeSubTabId}
        icon={icon}
        id={activeSubTab.dimension || activeSubTabId}
        name={name}
        data={entries}
        isLoading={isLoading}
        customRenderer={
          query.isLoadingError
            ? () => <PanelErrorState onRetry={() => void query.refetch()} />
            : !isLoading && entries.length === 0 && activeSubTab.emptyMessage
              ? () => (
                  <div className='flex flex-1 items-center justify-center px-6 py-8 text-center'>
                    <Text size='sm' colour='secondary'>
                      {activeSubTab.emptyMessage}
                    </Text>
                  </div>
                )
              : undefined
        }
        tabs={containerTabs}
        onTabChange={onSubTabChange}
        activeTabId={activeSubTabId}
        rowMapper={
          rowMapper ? (entry) => rowMapper(entry, activeSubTabId) : undefined
        }
        valueMapper={
          valueMapper
            ? (value) => valueMapper(value, activeSubTabId)
            : undefined
        }
        capitalize={capitalize?.includes(activeSubTabId)}
        getFilterLink={(dimension, value) =>
          getFilterLinkProp
            ? getFilterLinkProp(dimension, value, activeSubTabId)
            : getFilterLinkContext(dimension, value)
        }
        versionData={versionData}
        getVersionFilterLink={
          getVersionFilterLink
            ? (parent, version) =>
                getVersionFilterLink(parent, version, activeSubTabId)
            : undefined
        }
        valuesHeaderName={activeSubTab.valuesHeaderName ?? valuesHeaderName}
        highlightColour={highlightColour}
        detailsExtraColumns={
          activeSubTab.detailsExtraColumns ?? detailsExtraColumns
        }
        rowTooltipRenderer={rowTooltipRenderer}
        rowTooltipFollowCursor={rowTooltipFollowCursor}
        hidePercentageInDetails={hidePercentageInDetails}
        disableRowClick={activeSubTab.disableRowClick ?? disableRowClick}
        dataLoading={query.isFetching && !query.isFetchingNextPage}
        isRefetching={query.isRefetching}
        onLoadMore={query.hasNextPage ? () => query.fetchNextPage() : undefined}
        loadingMore={query.isFetchingNextPage}
      />
    </div>
  )
}
