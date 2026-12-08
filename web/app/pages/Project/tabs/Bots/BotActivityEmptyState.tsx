import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  CalendarBlankIcon,
  HeadCircuitIcon,
  FunnelSimpleIcon,
  ShieldCheckIcon,
  SparkleIcon,
} from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'

import type { BotScope } from '~/api/api.server'
import { DOCS_URL } from '~/lib/constants'
import { useViewProjectContext } from '~/pages/Project/View/ViewProject'
import Button from '~/ui/Button'
import { Text } from '~/ui/Text'
import { cn } from '~/utils/generic'

const illustrations = {
  all: { icon: HeadCircuitIcon, color: 'text-teal-600 dark:text-teal-400' },
  ai: { icon: SparkleIcon, color: 'text-violet-600 dark:text-violet-400' },
  blocked: {
    icon: ShieldCheckIcon,
    color: 'text-emerald-600 dark:text-emerald-400',
  },
  filtered: {
    icon: FunnelSimpleIcon,
    color: 'text-slate-500 dark:text-slate-400',
  },
}

const BotActivityEmptyState = ({
  scope,
  filtered,
  onClearFilters,
  onShowAll,
}: {
  scope: BotScope
  filtered: boolean
  onClearFilters: () => void
  onShowAll: () => void
}) => {
  const { t } = useTranslation('common')
  const { period, refCalendar } = useViewProjectContext()
  const state = filtered ? 'filtered' : scope
  const { icon: Icon, color } = illustrations[state]

  return (
    <div className='mx-auto flex min-h-64 max-w-2xl flex-col items-center justify-center gap-5 px-5 py-8 text-center sm:flex-row sm:gap-8 sm:px-8 sm:py-12 sm:text-left'>
      <div
        aria-hidden='true'
        className={cn(
          'bot-empty-radar grid size-24 shrink-0 place-items-center rounded-full sm:size-32',
          color,
        )}
      >
        <span className='grid size-11 place-items-center rounded-xl border border-current/20 bg-white shadow-xs sm:size-12 dark:bg-slate-900'>
          <Icon weight='duotone' className='size-6 sm:size-7' />
        </span>
      </div>
      <div className='max-w-sm min-w-0'>
        <Text
          as='h2'
          size='xl'
          weight='semibold'
          tracking='tight'
          className='text-balance'
        >
          {t(`project.bots.emptyState.${state}.title`)}
        </Text>
        <Text
          as='p'
          size='sm'
          colour='secondary'
          className='mt-1.5 leading-relaxed text-pretty'
        >
          {t(`project.bots.emptyState.${state}.description`)}
        </Text>
        <div className='mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-3 sm:justify-start'>
          {filtered ? (
            <Button size='sm' variant='secondary' onClick={onClearFilters}>
              {t('project.bots.emptyState.clearFilters')}
            </Button>
          ) : scope === 'blocked' ? (
            <Button size='sm' variant='secondary' onClick={onShowAll}>
              {t('project.bots.emptyState.showAll')}
              <ArrowRightIcon aria-hidden className='ml-1.5 size-4' />
            </Button>
          ) : (
            <>
              {period !== 'all' ? (
                <Button
                  size='sm'
                  variant='secondary'
                  onClick={() => refCalendar.current?.openCalendar()}
                >
                  <CalendarBlankIcon aria-hidden className='mr-1.5 size-4' />
                  {t('project.bots.emptyState.changeDates')}
                </Button>
              ) : null}
              <a
                href={`${DOCS_URL}/analytics-dashboard/bots#capturing-crawler-requests`}
                target='_blank'
                rel='noopener noreferrer'
                className='inline-flex items-center gap-1 rounded text-sm font-medium text-gray-700 underline-offset-4 hover:underline focus-visible:outline-offset-2 dark:text-gray-300'
              >
                {t('project.bots.emptyState.guide')}
                <ArrowUpRightIcon aria-hidden className='size-3.5' />
              </a>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default BotActivityEmptyState
