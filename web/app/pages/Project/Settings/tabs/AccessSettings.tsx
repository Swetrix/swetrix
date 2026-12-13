import React from 'react'
import { useTranslation } from 'react-i18next'

import { isSelfhosted } from '~/lib/constants'
import Checkbox from '~/ui/Checkbox'
import Input from '~/ui/Input'
import Select from '~/ui/Select'
import { Text } from '~/ui/Text'

interface AccessSettingsProps {
  form: {
    public?: boolean
    isPasswordProtected?: boolean
    organisationId?: string
  }
  setForm: (updater: (prev: any) => any) => void
  organisations: { id?: string; name: string }[]
  onAssignOrganisation: (id?: string) => Promise<void>
  openPasswordModal: () => void
  handleInput: (e: React.ChangeEvent<HTMLInputElement>) => void
  onPublicChange: (checked: boolean) => void
  onPasswordProtectionChange: (checked: boolean) => void
  sharableLink: string
}

const AccessSettings = ({
  form,
  setForm,
  organisations,
  onAssignOrganisation,
  openPasswordModal,
  handleInput,
  onPublicChange,
  onPasswordProtectionChange,
  sharableLink,
}: AccessSettingsProps) => {
  const { t } = useTranslation('common')

  return (
    <>
      <Text as='h3' size='lg' weight='bold'>
        {t('project.settings.access')}
      </Text>
      <Input
        name='sharableLink'
        label={t('project.settings.sharableLink')}
        hint={t('project.settings.sharableDesc')}
        value={sharableLink}
        className='mt-4'
        onChange={handleInput}
        error={null}
        disabled
      />
      <Checkbox
        checked={Boolean(form.public)}
        onChange={(checked) => {
          if (!form.isPasswordProtected || !checked) {
            onPublicChange(checked)
          }
        }}
        name='public'
        classes={{
          label: 'mt-4',
          hint: 'whitespace-pre-line',
        }}
        label={t('project.settings.public')}
        hint={t('project.settings.publicHint')}
      />
      <Checkbox
        checked={Boolean(form.isPasswordProtected)}
        onChange={(checked) => {
          if (!checked) {
            onPasswordProtectionChange(false)
            return
          }

          if (!form.public) {
            openPasswordModal()
          }
        }}
        name='isPasswordProtected'
        classes={{
          label: 'mt-4',
        }}
        label={t('project.settings.protected')}
        hint={t('project.settings.protectedHint')}
      />
      {!isSelfhosted && organisations.length > 1 ? (
        <div className='mt-4'>
          <Select
            items={organisations}
            keyExtractor={(item) => item.id || 'not-set'}
            labelExtractor={(item) => {
              if (item.id === undefined) {
                return <span className='italic'>{t('common.notSet')}</span>
              }

              return item.name
            }}
            onSelect={async (item) => {
              await onAssignOrganisation(item.id)
              setForm((oldForm: any) => ({
                ...oldForm,
                organisationId: item.id,
              }))
            }}
            label={t('project.settings.organisation')}
            hint={t('project.settings.organisationHint')}
            title={
              organisations.find((org) => org.id === form.organisationId)?.name
            }
            selectedItem={organisations.find(
              (org) => org.id === form.organisationId,
            )}
          />
        </div>
      ) : null}
    </>
  )
}

export default AccessSettings
