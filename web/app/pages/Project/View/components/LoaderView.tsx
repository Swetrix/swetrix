import { useTranslation } from 'react-i18next'

export const LoaderView = ({ title }: { title?: string }) => {
  const { t } = useTranslation('common')

  return (
    <div aria-busy='true' className='space-y-2'>
      {title ? (
        <h3 className='px-1 text-sm font-semibold text-gray-900 dark:text-gray-50'>
          {title}
        </h3>
      ) : null}
      <progress className='sr-only' aria-label={t('common.loading')} />
      <div aria-hidden className='space-y-2 motion-safe:animate-pulse'>
        {[0, 1, 2, 3, 4, 5].map((key) => (
          <div
            key={key}
            className='flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 sm:px-5 dark:border-slate-800/60 dark:bg-slate-900/25'
          >
            <div className='size-9 shrink-0 rounded-full bg-gray-200 dark:bg-slate-800' />
            <div className='flex-1 space-y-2'>
              <div className='h-3 w-1/3 max-w-40 rounded bg-gray-200 dark:bg-slate-800' />
              <div className='h-2.5 w-2/3 max-w-64 rounded bg-gray-200 dark:bg-slate-800' />
            </div>
            <div className='hidden h-2.5 w-24 rounded bg-gray-200 sm:block dark:bg-slate-800' />
          </div>
        ))}
      </div>
    </div>
  )
}
