import { ArrowUpRightIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import Alert from '~/ui/Alert'
import Button from '~/ui/Button'
import Checkbox from '~/ui/Checkbox'
import Input from '~/ui/Input'
import { Link } from '~/ui/Link'
import Modal from '~/ui/Modal'
import { Text } from '~/ui/Text'
import {
  isValidAnalyticsRetentionDays,
  MAX_ANALYTICS_RETENTION_DAYS,
} from '~/utils/validator'

interface DataRetentionProps {
  retentionDays: number
  isSaving: boolean
  onSave: (days: number) => void
}

const DataRetention = ({
  retentionDays,
  isSaving,
  onSave,
}: DataRetentionProps) => {
  const { t, i18n } = useTranslation('common')
  const [enabled, setEnabled] = useState(retentionDays > 0)
  const [days, setDays] = useState(retentionDays ? String(retentionDays) : '')
  const [cutoff, setCutoff] = useState<string | null>(null)
  const nextDays = enabled ? Number(days) : 0
  const valid = !enabled || isValidAnalyticsRetentionDays(days)
  const canSave = valid && nextDays !== retentionDays && !isSaving

  const save = () => {
    if (!canSave) return

    if (enabled && (retentionDays === 0 || nextDays < retentionDays)) {
      const date = new Date()
      date.setUTCDate(date.getUTCDate() - nextDays)
      setCutoff(
        date.toLocaleString(i18n.language, {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'UTC',
        }),
      )
      return
    }

    onSave(nextDays)
  }

  return (
    <form
      className='flex max-w-2xl flex-col items-start gap-5'
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <Checkbox
        label={t('project.settings.dataRetention.enabled')}
        hint={t('project.settings.dataRetention.hint')}
        checked={enabled}
        disabled={isSaving}
        onChange={setEnabled}
      />
      {enabled ? (
        <>
          <Input
            className='w-full max-w-xs'
            name='analyticsRetentionDays'
            label={t('project.settings.dataRetention.period')}
            type='number'
            inputMode='numeric'
            min={1}
            max={MAX_ANALYTICS_RETENTION_DAYS}
            required
            value={days}
            disabled={isSaving}
            onChange={(event) => setDays(event.target.value)}
            error={
              days && !valid
                ? t('project.settings.dataRetention.invalid')
                : null
            }
          />
          <Alert variant='warning'>
            {t('project.settings.dataRetention.warning')}
          </Alert>
        </>
      ) : retentionDays > 0 ? (
        <Text size='sm' colour='secondary'>
          {t('project.settings.dataRetention.disableHint')}
        </Text>
      ) : null}
      <div>
        <Text as='p' size='sm' colour='secondary'>
          {t('project.settings.dataRetention.exclusions')}
        </Text>
        <Link
          to='https://swetrix.com/docs/data-retention'
          target='_blank'
          rel='noreferrer'
          className='mt-1 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400'
        >
          {t('project.settings.dataRetention.learnMore')}
          <ArrowUpRightIcon className='size-3.5' aria-hidden='true' />
        </Link>
      </div>
      <Button type='submit' disabled={!canSave} loading={isSaving}>
        {t('project.settings.dataRetention.save')}
      </Button>
      <Modal
        type='warning'
        title={t('project.settings.dataRetention.confirmTitle', {
          count: nextDays,
        })}
        message={t('project.settings.dataRetention.confirmMessage', { cutoff })}
        isOpened={cutoff !== null}
        onClose={() => setCutoff(null)}
        onSubmit={() => {
          setCutoff(null)
          onSave(nextDays)
        }}
        submitDisabled={!canSave}
        submitText={t('common.confirm')}
        submitType='danger'
        closeText={t('common.cancel')}
      />
    </form>
  )
}

export default DataRetention
