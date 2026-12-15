import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'

import {
  useSessionDetailsQuery,
  useSessionsListQuery,
} from '~/hooks/v2/useV2Queries'
import {
  Session as SessionType,
  SessionDetails as SessionDetailsType,
  SessionReplayMetadata,
} from '~/lib/models/Project'
import NoSessions from '~/pages/Project/tabs/Sessions/components/NoSessions'
import { SessionDetailView } from '~/pages/Project/tabs/Sessions/SessionDetailView'
import { Sessions } from '~/pages/Project/tabs/Sessions/Sessions'
import DashboardHeader from '~/pages/Project/View/components/DashboardHeader'
import Filters from '~/pages/Project/View/components/Filters'
import ProjectViewHeaderActions from '~/pages/Project/View/components/ProjectViewHeaderActions'
import TabErrorBoundary from '~/pages/Project/View/components/TabErrorBoundary'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'
import { useCurrentProject } from '~/providers/CurrentProjectProvider'
import { QueryList } from '../components/QueryList'
import type { PageflowEvent } from './Pageflow'

interface SessionDetailsData {
  psid?: string
  pages?: PageflowEvent[]
  details?: SessionDetailsType
  chart?: {
    x: string[]
    pageviews?: number[]
    customEvents?: number[]
    errors?: number[]
  }
  timeBucket?: string | null
  replay?: SessionReplayMetadata | null
}

interface SessionsViewProps {
  tnMapping: Record<string, string>
  rotateXAxis: boolean
}

function SessionsViewWrapper(props: SessionsViewProps) {
  const [searchParams] = useSearchParams()
  const resetKey = `sessions:${searchParams.toString()}`

  return (
    <TabErrorBoundary
      titleKey='dashboard.failedToLoadSessions'
      resetKey={resetKey}
    >
      <SessionsViewInner {...props} />
    </TabErrorBoundary>
  )
}

const SessionsViewInner = ({ tnMapping, rotateXAxis }: SessionsViewProps) => {
  const { project } = useCurrentProject()
  const { timezone, filters, timeFormat } = useViewProjectContext()
  const { t } = useTranslation('common')
  const [searchParams] = useSearchParams()

  const activePSID = useMemo(() => {
    return searchParams.get('psid')
  }, [searchParams])

  const listQuery = useSessionsListQuery({ enabled: !activePSID })
  const detailsQuery = useSessionDetailsQuery(activePSID)

  const sessions = useMemo(() => {
    const rows = (listQuery.data?.pages || []).flatMap(
      (page) => page.data,
    ) as unknown as SessionType[]

    const seen = new Set<string>()
    return rows.filter((session) => {
      if (seen.has(session.psid)) {
        return false
      }
      seen.add(session.psid)
      return true
    })
  }, [listQuery.data])

  const activeSession = useMemo(() => {
    const data = detailsQuery.data?.data as SessionDetailsData | undefined
    if (!data) {
      return null
    }

    const matchingSession = sessions.find((s) => s.psid === activePSID)
    const pages = data.pages || []
    const lastPage = pages.length > 0 ? pages[pages.length - 1] : null
    const apiDetails = (data.details || {}) as SessionDetailsType

    const details: SessionDetailsType = {
      ...apiDetails,
      isLive: matchingSession
        ? matchingSession.isLive === 1
        : apiDetails.isLive,
      revenue: apiDetails.revenue ?? matchingSession?.revenue,
      refunds: apiDetails.refunds ?? matchingSession?.refunds,
    }

    return {
      details,
      chart: data.chart,
      pages,
      timeBucket: data.timeBucket || undefined,
      sessionStart: matchingSession?.sessionStart || pages[0]?.created,
      lastActivity: matchingSession?.lastActivity || lastPage?.created,
      replay: data.replay,
    }
  }, [detailsQuery.data, sessions, activePSID])

  // Search params without the session id. Needed for the back button.
  const pureSearchParams = useMemo(() => {
    const newSearchParams = new URLSearchParams(searchParams.toString())
    newSearchParams.delete('psid')
    return newSearchParams.toString()
  }, [searchParams])

  const dataNames = useMemo(
    () => ({
      pageviews: t('dashboard.pageviews'),
      customEvents: t('dashboard.events'),
      errors: t('dashboard.errors'),
    }),
    [t],
  )

  if (activePSID) {
    return (
      <SessionDetailView
        key={activePSID}
        activeSession={activeSession}
        sessionId={activePSID}
        sessionLoading={detailsQuery.isPending}
        onRetry={
          detailsQuery.isLoadingError
            ? () => void detailsQuery.refetch()
            : undefined
        }
        timeFormat={timeFormat}
        rotateXAxis={rotateXAxis}
        dataNames={dataNames}
        currency={project?.revenueCurrency}
        websiteUrl={project?.websiteUrl}
        backLink={`?${pureSearchParams}`}
        backButtonLabel={t('project.backToSessions')}
      />
    )
  }

  // Sessions List View
  return (
    <>
      <DashboardHeader
        showLiveVisitors
        rightContent={<ProjectViewHeaderActions tnMapping={tnMapping} />}
      />
      <Filters className='mb-3' tnMapping={tnMapping} />
      <QueryList
        title={t('dashboard.sessions')}
        query={listQuery}
        empty={!sessions.length}
        emptyState={<NoSessions filters={filters} />}
      >
        <Sessions
          sessions={sessions}
          timeFormat={timeFormat}
          timezone={timezone}
          currency={project?.revenueCurrency}
        />
      </QueryList>
    </>
  )
}

const SessionsView = SessionsViewWrapper

export default SessionsView
