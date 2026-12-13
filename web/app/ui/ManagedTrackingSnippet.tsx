import { useTranslation } from 'react-i18next'

import { isSelfhosted, isStaging } from '~/lib/constants'
import Alert from '~/ui/Alert'
import CopyButton from '~/ui/CopyButton'
import { getManagedTrackingSnippet } from '~/utils/managed-tracker'

export const TrackerOriginWarning = () => {
  const { t } = useTranslation('common')
  return (
    <Alert variant='warning'>
      {t(
        isStaging && !isSelfhosted
          ? 'onboarding.installTracking.missingStagingUrl'
          : 'onboarding.installTracking.missingBaseUrl',
      )}
    </Alert>
  )
}

const ManagedTrackingSnippet = ({
  projectId,
  proxyHostname,
}: {
  projectId: string
  proxyHostname?: string
}) => {
  const snippet = getManagedTrackingSnippet(projectId, proxyHostname)
  if (!snippet) return <TrackerOriginWarning />

  return (
    <div className='flex items-start gap-3 rounded-lg border border-gray-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950'>
      <code className='min-w-0 flex-1 self-center font-mono text-xs leading-relaxed wrap-anywhere text-gray-800 dark:text-gray-200'>
        {snippet}
      </code>
      <CopyButton value={snippet} className='shrink-0' />
    </div>
  )
}

export default ManagedTrackingSnippet
