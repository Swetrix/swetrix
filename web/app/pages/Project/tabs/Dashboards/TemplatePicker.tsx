import {
  ChartLineUpIcon,
  HeartbeatIcon,
  MegaphoneIcon,
  PlusIcon,
} from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { templates, type Template } from './widgets'

const icons = {
  blank: PlusIcon,
  overview: ChartLineUpIcon,
  acquisition: MegaphoneIcon,
  health: HeartbeatIcon,
}

export default function TemplatePicker({
  onSelect,
}: {
  onSelect: (template: Template) => void
}) {
  const { t } = useTranslation('common')
  return (
    <div className='grid gap-3 text-left sm:grid-cols-2'>
      {templates.map((template) => {
        const Icon = icons[template]
        return (
          <button
            key={template}
            type='button'
            onClick={() => onSelect(template)}
            className='flex items-start gap-3 rounded-lg border border-gray-200 bg-white p-4 text-left transition-colors hover:border-slate-400 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-hidden dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-300'
          >
            <Icon
              aria-hidden
              className='size-5 shrink-0 text-slate-600 dark:text-slate-300'
            />
            <span>
              <span className='block text-sm font-medium text-gray-900 dark:text-gray-50'>
                {t(`project.dashboards.templates.${template}.name`)}
              </span>
              <span className='mt-1 block text-sm text-gray-500 dark:text-gray-400'>
                {t(`project.dashboards.templates.${template}.description`)}
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
