import { useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'

import {
  useProfileDetailsQuery,
  useProfileSessionsQuery,
  useProfilesListQuery,
} from '~/hooks/v2/useV2Queries'
import {
  Profile,
  ProfileDetails as ProfileDetailsType,
} from '~/lib/models/Project'
import NoProfiles from '~/pages/Project/tabs/Profiles/components/NoProfiles'
import {
  ProfileDetails,
  type ProfileSession,
} from '~/pages/Project/tabs/Profiles/ProfileDetails'
import { Profiles } from '~/pages/Project/tabs/Profiles/Profiles'
import DashboardHeader from '~/pages/Project/View/components/DashboardHeader'
import ProjectViewHeaderActions from '~/pages/Project/View/components/ProjectViewHeaderActions'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'
import { useCurrentProject } from '~/providers/CurrentProjectProvider'

import Filters from '../../View/components/Filters'
import { QueryList } from '../components/QueryList'

interface ProfilesViewProps {
  tnMapping: Record<string, string>
}

const ProfilesView = ({ tnMapping }: ProfilesViewProps) => {
  const { project } = useCurrentProject()
  const { filters, timeFormat } = useViewProjectContext()
  const { t } = useTranslation('common')
  const [searchParams] = useSearchParams()
  const [profileTypeFilter, setProfileTypeFilter] = useState<
    'all' | 'anonymous' | 'identified'
  >('all')

  const activeProfileId = useMemo(() => {
    return searchParams.get('profileId')
  }, [searchParams])

  const profilesQuery = useProfilesListQuery({
    profileType: profileTypeFilter,
    enabled: !activeProfileId,
  })
  const profileDetailsQuery = useProfileDetailsQuery(activeProfileId)
  const profileSessionsQuery = useProfileSessionsQuery(activeProfileId)

  const profiles = useMemo(() => {
    const rows = (profilesQuery.data?.pages || []).flatMap(
      (page) => page.data,
    ) as unknown as Profile[]

    const seen = new Set<string>()
    return rows.filter((profile) => {
      if (seen.has(profile.profileId)) {
        return false
      }
      seen.add(profile.profileId)
      return true
    })
  }, [profilesQuery.data])

  const profileSessions = useMemo(
    () =>
      (profileSessionsQuery.data?.pages || []).flatMap(
        (page) => page.data,
      ) as unknown as ProfileSession[],
    [profileSessionsQuery.data],
  )

  if (activeProfileId) {
    const backSearchParams = (() => {
      const params = new URLSearchParams(searchParams)
      params.delete('profileId')
      return params.toString()
    })()

    const activeProfile =
      (profileDetailsQuery.data?.data as unknown as
        | ProfileDetailsType
        | undefined) || null

    return (
      <ProfileDetails
        key={activeProfileId}
        details={activeProfile}
        loading={profileDetailsQuery.isPending}
        onRetry={() => void profileDetailsQuery.refetch()}
        sessions={profileSessions}
        sessionsQuery={profileSessionsQuery}
        timeFormat={timeFormat}
        currency={project?.revenueCurrency}
        websiteUrl={project?.websiteUrl}
        backLink={`?${backSearchParams}`}
        backButtonLabel={t('project.backToUsers')}
      />
    )
  }

  return (
    <>
      <DashboardHeader
        showLiveVisitors
        rightContent={<ProjectViewHeaderActions tnMapping={tnMapping} />}
        profileTypeFilter={profileTypeFilter}
        onProfileTypeFilterChange={setProfileTypeFilter}
      />
      <Filters className='mb-3' tnMapping={tnMapping} />
      <QueryList
        title={t('dashboard.profiles')}
        query={profilesQuery}
        empty={!profiles.length}
        emptyState={<NoProfiles filters={filters} />}
      >
        <Profiles profiles={profiles} timeFormat={timeFormat} />
      </QueryList>
    </>
  )
}

export default ProfilesView
