import { LockSimpleIcon } from '@phosphor-icons/react'
import cx from 'clsx'
import { useTranslation } from 'react-i18next'

import type { TwoFactorLockedProject } from '~/lib/models/Project'
import { Badge } from '~/ui/Badge'
import { Link } from '~/ui/Link'
import { Text } from '~/ui/Text'
import Tooltip from '~/ui/Tooltip'
import routes from '~/utils/routes'

export default function LockedProjectCard({
  project,
  viewMode,
}: {
  project: TwoFactorLockedProject
  viewMode: 'grid' | 'list'
}) {
  const { t } = useTranslation('common')
  const hint = t('dashboard.twoFactorProjectHint', {
    organisation: project.organisationName,
  })

  return (
    <div
      className={cx(
        'flex justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 dark:border-slate-800/60 dark:bg-slate-900/25',
        viewMode === 'list'
          ? 'items-center px-6 py-4'
          : 'min-h-[153.1px] flex-col items-start p-4',
      )}
    >
      <div className='max-w-full min-w-0'>
        <Text as='p' size='lg' weight='semibold' truncate>
          {project.name}
        </Text>
        <Badge className='mt-1' colour='sky' label={project.organisationName} />
      </div>
      <Tooltip
        asChild
        ariaLabel={t('dashboard.twoFactorProjectSetup', {
          project: project.name,
        })}
        text={hint}
        tooltipNode={
          <Link
            to={routes.two_factor_settings}
            className='inline-flex items-center gap-1.5 rounded text-sm font-medium text-gray-700 hover:underline dark:text-slate-300'
          >
            <LockSimpleIcon className='size-4 shrink-0' aria-hidden='true' />
            {t('profileSettings.2faEnableBtn')}
          </Link>
        }
      />
    </div>
  )
}
