import _isEmpty from 'lodash/isEmpty'
import {
  lazy,
  Suspense,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useLoaderData, useRevalidator, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import type {
  SessionReplayListItem,
  SessionReplayMetadata,
  SessionReplaysResponse,
} from '~/api/api.server'
import {
  useDeleteSessionReplayProxy,
  useSessionReplaysProxy,
} from '~/hooks/useAnalyticsProxy'
import DashboardHeader from '~/pages/Project/View/components/DashboardHeader'
import { PanelErrorState } from '~/pages/Project/View/Panels'
import { RefetchIndicator } from '~/pages/Project/View/v2/loading'
import Filters from '~/pages/Project/View/components/Filters'
import ProjectViewHeaderActions from '~/pages/Project/View/components/ProjectViewHeaderActions'
import TabErrorBoundary from '~/pages/Project/View/components/TabErrorBoundary'
import {
  useRefreshTriggers,
  useViewProjectContext,
} from '~/pages/Project/View/ViewProject'
import { getFormatDate } from '~/pages/Project/View/ViewProject.helpers'
import { useCurrentProject } from '~/providers/CurrentProjectProvider'
import type { ProjectLoaderData } from '~/routes/projects.$id'
import InfiniteScrollTrigger from '~/ui/InfiniteScrollTrigger'
import Modal from '~/ui/Modal'

import { LoaderView } from '../../View/components/LoaderView'
import NoReplays from './NoReplays'
import { Replays } from './Replays'

const SessionReplayModal = lazy(() => import('../Sessions/SessionReplayModal'))

const REPLAYS_TAKE = 30

interface ReplaysViewProps {
  tnMapping: Record<string, string>
}

interface DeferredReplaysData {
  replaysData: SessionReplaysResponse | null
}

function ReplaysDataResolver({
  children,
}: {
  children: (data: DeferredReplaysData) => React.ReactNode
}) {
  const revalidator = useRevalidator()
  const { replaysData: replaysDataPromise } = useLoaderData<ProjectLoaderData>()

  const replaysData = replaysDataPromise ? use(replaysDataPromise) : null

  if (replaysDataPromise && !replaysData) {
    return <PanelErrorState onRetry={() => void revalidator.revalidate()} />
  }

  return <>{children({ replaysData })}</>
}

const getReplayMetadata = (
  replay: SessionReplayListItem | null,
  replayId: string,
): SessionReplayMetadata => ({
  hasReplay: true,
  replayId: replay?.replayId || replayId,
  privacyMode: replay?.privacyMode || 'normal',
  chunkCount: replay?.chunkCount || 0,
  eventCount: replay?.eventCount || 0,
  replayDuration: replay?.replayDuration || 0,
  replayExpiresAt: replay?.replayExpiresAt || '',
})

function ReplaysViewWrapper(props: ReplaysViewProps) {
  const { t } = useTranslation('common')
  const [searchParams] = useSearchParams()
  const { replaysRefreshTrigger } = useRefreshTriggers()
  const resetKey = `replays:${searchParams.toString()}:${replaysRefreshTrigger}`

  return (
    <TabErrorBoundary
      titleKey='dashboard.failedToLoadReplays'
      resetKey={resetKey}
    >
      <DashboardHeader
        showLiveVisitors
        rightContent={<ProjectViewHeaderActions tnMapping={props.tnMapping} />}
      />
      <Suspense fallback={<LoaderView title={t('dashboard.replays')} />}>
        <ReplaysDataResolver>
          {(deferredData) => (
            <ReplaysViewInner {...props} deferredData={deferredData} />
          )}
        </ReplaysDataResolver>
      </Suspense>
    </TabErrorBoundary>
  )
}

interface ReplaysViewInnerProps extends ReplaysViewProps {
  deferredData: DeferredReplaysData
}

const ReplaysViewInner = ({
  tnMapping,
  deferredData,
}: ReplaysViewInnerProps) => {
  const { id, project } = useCurrentProject()
  const revalidator = useRevalidator()
  const { replaysRefreshTrigger } = useRefreshTriggers()
  const { timezone, period, dateRange, filters, timeFormat } =
    useViewProjectContext()
  const { t } = useTranslation('common')
  const [searchParams, setSearchParams] = useSearchParams()
  const replaysProxy = useSessionReplaysProxy()
  const deleteReplayProxy = useDeleteSessionReplayProxy()

  const [replays, setReplays] = useState<SessionReplayListItem[]>(
    () => deferredData.replaysData?.replays || [],
  )
  const [replayToDelete, setReplayToDelete] =
    useState<SessionReplayListItem | null>(null)
  const [replaysSkip, setReplaysSkip] = useState(REPLAYS_TAKE)
  const [canLoadMoreReplays, setCanLoadMoreReplays] = useState(
    () => (deferredData.replaysData?.replays?.length || 0) >= REPLAYS_TAKE,
  )
  const [error, setError] = useState<string | null>(null)
  const isMountedRef = useRef(true)
  const requestIdRef = useRef(0)

  const activePSID = searchParams.get('psid')
  const activeReplayId = searchParams.get('replayId')
  const activeReplay = useMemo(() => {
    if (!activePSID || !activeReplayId) return null

    return (
      replays.find(
        (replay) =>
          replay.psid === activePSID && replay.replayId === activeReplayId,
      ) || null
    )
  }, [activePSID, activeReplayId, replays])
  const replayToDeleteKey = replayToDelete
    ? `${replayToDelete.psid}:${replayToDelete.replayId}`
    : null

  const replaysLoading =
    revalidator.state === 'loading' || replaysProxy.isLoading

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (deferredData.replaysData && revalidator.state === 'idle') {
      const replaysList = deferredData.replaysData.replays || []
      setReplays(replaysList)
      setReplaysSkip(REPLAYS_TAKE)
      setCanLoadMoreReplays(replaysList.length >= REPLAYS_TAKE)
      setError(null)
    }
  }, [deferredData.replaysData, revalidator.state])

  const getReplaysParams = (take: number, skip: number) => {
    let from: string | undefined
    let to: string | undefined

    if (dateRange) {
      from = getFormatDate(dateRange[0])
      to = getFormatDate(dateRange[1])
    }

    return {
      timeBucket: 'day',
      period: period === 'custom' ? '' : period,
      from,
      to,
      timezone,
      filters,
      take,
      skip,
    }
  }

  const loadReplays = async (
    forcedSkip?: number,
    override?: boolean,
    options: { take?: number; limit?: number } = {},
  ) => {
    if (replaysLoading) return

    const requestId = ++requestIdRef.current
    const skip = typeof forcedSkip === 'number' ? forcedSkip : replaysSkip
    const take = options.take || REPLAYS_TAKE

    const data = await replaysProxy.fetchSessionReplays(
      id,
      getReplaysParams(take, skip),
    )

    if (requestId !== requestIdRef.current || !isMountedRef.current) {
      return
    }

    if (!data) {
      setError(replaysProxy.error || t('apiNotifications.somethingWentWrong'))
      return
    }

    const newReplays = data.replays || []
    const visibleReplays =
      typeof options.limit === 'number'
        ? newReplays.slice(0, options.limit)
        : newReplays

    setError(null)

    if (override) {
      setReplays(visibleReplays)
      setReplaysSkip(visibleReplays.length)
    } else {
      setReplays((prev) => {
        const existingIds = new Set(
          prev.map((replay) => `${replay.psid}:${replay.replayId}`),
        )
        const uniqueNewReplays = visibleReplays.filter(
          (replay) => !existingIds.has(`${replay.psid}:${replay.replayId}`),
        )
        return [...prev, ...uniqueNewReplays]
      })
      setReplaysSkip((prev) => prev + visibleReplays.length)
    }

    if (typeof options.limit === 'number') {
      setCanLoadMoreReplays(newReplays.length > options.limit)
    } else {
      setCanLoadMoreReplays(newReplays.length >= take)
    }
  }

  useEffect(() => {
    if (replaysRefreshTrigger > 0) {
      const limit = Math.max(replays.length, REPLAYS_TAKE)
      loadReplays(0, true, { take: limit + 1, limit })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replaysRefreshTrigger])

  const closeReplay = () => {
    const params = new URLSearchParams(searchParams)
    params.delete('psid')
    params.delete('replayId')
    setSearchParams(params)
  }

  const removeReplayFromList = (psid: string, replayId: string) => {
    const removedReplayKey = `${psid}:${replayId}`
    const removed = replays.some(
      (replay) => `${replay.psid}:${replay.replayId}` === removedReplayKey,
    )

    setReplays((prev) =>
      prev.filter(
        (replay) => `${replay.psid}:${replay.replayId}` !== removedReplayKey,
      ),
    )
    if (removed) {
      setReplaysSkip((prev) => Math.max(0, prev - 1))
    }
  }

  const deleteReplay = async () => {
    if (!replayToDelete || deleteReplayProxy.isLoading) return

    const deletedReplay = replayToDelete
    const result = await deleteReplayProxy.deleteSessionReplay(
      id,
      deletedReplay.psid,
      deletedReplay.replayId,
    )

    if (!result) {
      toast.error(
        deleteReplayProxy.error || t('project.sessionReplay.deleteFailed'),
      )
      return
    }

    removeReplayFromList(deletedReplay.psid, deletedReplay.replayId)

    if (
      activePSID === deletedReplay.psid &&
      activeReplayId === deletedReplay.replayId
    ) {
      closeReplay()
    }

    setReplayToDelete(null)
    toast.success(t('project.sessionReplay.deleted'))
  }

  return (
    <>
      <div className='relative'>
        {replaysLoading && replays.length > 0 ? <RefetchIndicator /> : null}
        {!_isEmpty(replays) ? (
          <Filters className='mb-3' tnMapping={tnMapping} />
        ) : null}
        {replaysLoading && _isEmpty(replays) ? (
          <LoaderView title={t('dashboard.replays')} />
        ) : null}
        {!error && !replaysLoading && _isEmpty(replays) ? (
          <NoReplays
            filters={filters}
            hasReplayData={Boolean(project?.isReplayDataExists)}
          />
        ) : null}
        <Replays
          replays={replays}
          timeFormat={timeFormat}
          timezone={timezone}
          currency={project?.revenueCurrency}
          onDeleteReplay={setReplayToDelete}
          deletingReplayKey={
            deleteReplayProxy.isLoading ? replayToDeleteKey : null
          }
        />
        {error && !replaysLoading ? (
          <PanelErrorState
            onRetry={() =>
              void loadReplays(0, true, {
                take: Math.max(replays.length, REPLAYS_TAKE),
              })
            }
          />
        ) : null}
        <InfiniteScrollTrigger
          hasMore={canLoadMoreReplays && !error}
          isLoading={replaysLoading}
          onLoadMore={() => loadReplays()}
          disabled={replaysLoading}
          className={replaysLoading && _isEmpty(replays) ? 'hidden' : ''}
          spinnerClassName='mr-0! ml-0!'
        />
      </div>
      {activePSID && activeReplayId ? (
        <Suspense fallback={null}>
          <SessionReplayModal
            isOpen
            onClose={closeReplay}
            projectId={id}
            psid={activePSID}
            replay={getReplayMetadata(activeReplay, activeReplayId)}
            replayId={activeReplayId}
            timeFormat={timeFormat}
            onDeleted={(deletedReplayId) => {
              if (deletedReplayId) {
                removeReplayFromList(activePSID, deletedReplayId)
              }
            }}
          />
        </Suspense>
      ) : null}
      <Modal
        type='warning'
        title={t('project.sessionReplay.deleteConfirmTitle')}
        message={t('project.sessionReplay.deleteConfirmMessage')}
        isOpened={Boolean(replayToDelete)}
        onClose={() => {
          if (!deleteReplayProxy.isLoading) {
            setReplayToDelete(null)
          }
        }}
        onSubmit={deleteReplay}
        closeText={t('common.cancel')}
        submitText={t('common.delete')}
        submitType='danger'
        isLoading={deleteReplayProxy.isLoading}
      />
    </>
  )
}

const ReplaysView = ReplaysViewWrapper

export default ReplaysView
