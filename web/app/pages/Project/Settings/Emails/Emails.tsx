import cx from 'clsx'
import dayjs from 'dayjs'
import _filter from 'lodash/filter'
import _isEmpty from 'lodash/isEmpty'
import _keys from 'lodash/keys'
import _map from 'lodash/map'
import _toLower from 'lodash/toLower'
import {
  EnvelopeSimpleIcon,
  TrashIcon,
  CaretDownIcon,
  CheckIcon,
} from '@phosphor-icons/react'
import React, { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useFetcher, useParams } from 'react-router'
import { toast } from 'sonner'

import { useDeduplicateFetcherResponse } from '~/hooks/useDeduplicateFetcherResponse'
import useOnClickOutside from '~/hooks/useOnClickOutside'
import { reportFrequencyForEmailsOptions } from '~/lib/constants'
import { Subscriber } from '~/lib/models/Subscriber'
import { ProjectSettingsActionData } from '~/routes/projects.settings.$id'
import { Badge } from '~/ui/Badge'
import Button from '~/ui/Button'
import Input from '~/ui/Input'
import Loader from '~/ui/Loader'
import Modal from '~/ui/Modal'
import { RadioCardGroup } from '~/ui/RadioCardGroup'
import { Text } from '~/ui/Text'
import { isValidEmail } from '~/utils/validator'

interface ModalMessageProps {
  handleInput: (e: React.ChangeEvent<HTMLInputElement>) => void
  setForm: React.Dispatch<
    React.SetStateAction<{ email: string; reportFrequency: string }>
  >
  beenSubmitted: boolean
  errors: {
    email?: string
    reportFrequency?: string
  }
  form: {
    email: string
    reportFrequency: string
  }
}

const ModalMessage = ({
  handleInput,
  setForm,
  beenSubmitted,
  errors,
  form,
}: ModalMessageProps) => {
  const { t } = useTranslation('common')

  return (
    <div>
      <Text as='h2' size='xl' weight='bold' colour='secondary'>
        {t('project.settings.addARecipient')}
      </Text>
      <Text as='p' colour='secondary' className='mt-2'>
        {t('project.settings.addARecipientDesc')}
      </Text>
      <Input
        name='email'
        type='email'
        label={t('auth.common.email')}
        value={form.email}
        placeholder={t('common.emailPlaceholder')}
        className='mt-4'
        onChange={handleInput}
        error={beenSubmitted ? errors.email : null}
      />
      <RadioCardGroup
        name='reportFrequency'
        label={t('project.emails.reportFrequency')}
        className='mt-4'
        value={form.reportFrequency || null}
        onChange={(reportFrequency) =>
          setForm((prev) => ({ ...prev, reportFrequency }))
        }
        error={errors.reportFrequency}
        options={reportFrequencyForEmailsOptions.map((item) => ({
          value: item.value,
          label: t(`profileSettings.${item.value}`),
        }))}
      />
    </div>
  )
}

interface EmailListProps {
  data: {
    id: string
    addedAt: string
    isConfirmed: boolean
    projectId: string
    email: string
    reportFrequency: string
  }
  onRemove: () => void
  setEmails: (
    value: Subscriber[] | ((prevVar: Subscriber[]) => Subscriber[]),
  ) => void
}

const EmailList = ({ data, onRemove, setEmails }: EmailListProps) => {
  const {
    t,
    i18n: { language },
  } = useTranslation('common')
  const { id: projectId } = useParams()
  const fetcher = useFetcher<ProjectSettingsActionData>()
  const shouldHandleFetcherData =
    useDeduplicateFetcherResponse<ProjectSettingsActionData>()
  const [open, setOpen] = useState(false)
  const openRef = useRef<HTMLUListElement>(null)
  useOnClickOutside(openRef, () => setOpen(false))
  const { id, addedAt, isConfirmed, email, reportFrequency } = data || {}

  useEffect(() => {
    if (!fetcher.data) return
    if (!shouldHandleFetcherData(fetcher.data)) return

    if (fetcher.data?.intent === 'update-subscriber') {
      if (fetcher.data.success && fetcher.data.subscriber) {
        const updated = fetcher.data.subscriber
        setEmails((prev) =>
          _map(prev, (item) => (item.id === updated.id ? updated : item)),
        )
        toast.success(t('apiNotifications.updatedPeriodEmailReports'))
      } else if (fetcher.data.error) {
        toast.error(
          typeof fetcher.data.error === 'string'
            ? fetcher.data.error
            : t('apiNotifications.updatedPeriodEmailReportsError'),
        )
      }
    }
  }, [fetcher.data, setEmails, t, shouldHandleFetcherData])

  const changeRole = (reportType: { value: string; label: string }) => {
    if (reportType.value === reportFrequency || fetcher.state !== 'idle') return

    fetcher.submit(
      {
        intent: 'update-subscriber',
        subscriberId: id,
        reportFrequency: reportType.value,
      },
      { method: 'post', action: `/projects/settings/${projectId}` },
    )
    setOpen(false)
  }

  return (
    <tr className='bg-white hover:bg-gray-50 dark:bg-slate-950 dark:hover:bg-slate-900/50'>
      <td className='px-4 py-3 text-sm whitespace-nowrap text-gray-900 dark:text-gray-100'>
        {email}
      </td>
      <td className='px-4 py-3 text-sm whitespace-nowrap text-gray-900 dark:text-gray-100'>
        {language === 'en'
          ? dayjs(addedAt).locale(language).format('MMMM D, YYYY')
          : dayjs(addedAt).locale(language).format('D MMMM, YYYY')}
      </td>
      <td className='px-4 py-3 text-right text-sm whitespace-nowrap'>
        {isConfirmed ? (
          <div>
            <button
              onClick={() => setOpen(!open)}
              type='button'
              className='inline-flex items-center rounded-full border border-gray-200 bg-white py-0.5 pr-1 pl-2 text-sm leading-5 font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-gray-600'
            >
              {t(`profileSettings.${_toLower(reportFrequency)}`)}
              <CaretDownIcon
                style={{ transform: open ? 'rotate(180deg)' : '' }}
                className='ml-0.5 h-4 w-4 pt-px'
              />
            </button>
            {open ? (
              <ul
                ref={openRef}
                className='absolute right-0 z-10 mt-2 w-72 origin-top-right divide-y divide-gray-200 rounded-md bg-white text-left focus:outline-hidden dark:divide-gray-700 dark:bg-slate-950'
              >
                {_map(reportFrequencyForEmailsOptions, (item, index) => (
                  <li key={item.value}>
                    <button
                      type='button'
                      onClick={() => changeRole(item)}
                      className={cx(
                        'group flex w-full cursor-pointer items-center justify-between p-4 text-left hover:bg-indigo-600',
                        index === 0 && 'rounded-t-md',
                      )}
                    >
                      <div>
                        <Text
                          as='span'
                          weight='bold'
                          colour='secondary'
                          className='group-hover:text-gray-200'
                        >
                          {t(`profileSettings.${_toLower(item.label)}`)}
                        </Text>
                      </div>
                      {reportFrequency === item.value ? (
                        <span className='text-indigo-600 group-hover:text-gray-200'>
                          <CheckIcon
                            className='ml-1 h-7 w-7 pt-px'
                            aria-hidden='true'
                          />
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
                <li>
                  <button
                    type='button'
                    onClick={onRemove}
                    className='group flex w-full cursor-pointer items-center justify-between rounded-b-md p-4 text-left hover:bg-gray-200 dark:hover:bg-gray-700'
                  >
                    <Text
                      as='span'
                      weight='bold'
                      className='text-red-600 dark:text-red-500'
                    >
                      {t('project.settings.removeMember')}
                    </Text>
                  </button>
                </li>
              </ul>
            ) : null}
          </div>
        ) : (
          <div className='flex items-center justify-end'>
            <Badge
              colour='yellow'
              className='mr-3'
              label={t('common.pending')}
            />
            <Button
              size='xs'
              type='button'
              className='rounded-md bg-white text-base font-medium text-indigo-700 hover:bg-indigo-50 dark:border-gray-600 dark:bg-slate-900 dark:text-gray-50 dark:hover:bg-slate-800'
              onClick={onRemove}
            >
              <TrashIcon className='h-4 w-4' />
            </Button>
          </div>
        )}
      </td>
    </tr>
  )
}

const NoSubscribers = ({ onAdd }: { onAdd: () => void }) => {
  const { t } = useTranslation('common')

  return (
    <div className='mt-6 rounded-lg border border-dashed border-gray-300 bg-gray-50/40 p-8 text-center dark:border-slate-700 dark:bg-slate-900/30'>
      <div className='mx-auto flex size-12 items-center justify-center rounded-lg bg-white ring-1 ring-gray-200 ring-inset dark:bg-slate-950 dark:ring-slate-700'>
        <EnvelopeSimpleIcon
          className='size-6 text-slate-500 dark:text-slate-400'
          weight='duotone'
        />
      </div>
      <Text as='p' size='base' weight='semibold' className='mt-4'>
        {t('project.emails.emptyTitle')}
      </Text>
      <Text
        as='p'
        size='sm'
        colour='secondary'
        className='mx-auto mt-1 max-w-md'
      >
        {t('project.emails.emptyDescription')}
      </Text>
      <div className='mt-5 flex justify-center'>
        <Button onClick={onAdd}>
          <span className='inline-flex items-center gap-1'>
            <EnvelopeSimpleIcon className='size-4' aria-hidden />
            {t('project.emails.add')}
          </span>
        </Button>
      </div>
    </div>
  )
}

const Emails = ({ projectId }: { projectId: string }) => {
  const [showModal, setShowModal] = useState(false)
  const { t } = useTranslation('common')
  const fetcher = useFetcher<ProjectSettingsActionData>()
  const loadFetcher = useFetcher<ProjectSettingsActionData>()
  const removeFetcher = useFetcher<ProjectSettingsActionData>()
  const [form, setForm] = useState<{
    email: string
    reportFrequency: string
  }>({
    email: '',
    reportFrequency: reportFrequencyForEmailsOptions[3].value,
  })
  const [beenSubmitted, setBeenSubmitted] = useState(false)
  const [errors, setErrors] = useState<{
    email?: string
    reportFrequency?: string
  }>({})
  const [validated, setValidated] = useState(false)
  const [emails, setEmails] = useState<Subscriber[]>([])
  const [loading, setLoading] = useState(true)
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
  })

  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [emailToRemove, setEmailToRemove] = useState<Subscriber | null>(null)
  const removingEmailId = useRef<string | null>(null)
  const shouldHandleLoadData =
    useDeduplicateFetcherResponse<ProjectSettingsActionData>()
  const shouldHandleFetcherData =
    useDeduplicateFetcherResponse<ProjectSettingsActionData>()
  const shouldHandleRemoveData =
    useDeduplicateFetcherResponse<ProjectSettingsActionData>()

  const isDeleting = removeFetcher.state !== 'idle'

  useEffect(() => {
    loadFetcher.submit(
      {
        intent: 'get-subscribers',
        offset: String(pagination.page - 1),
        limit: String(pagination.limit),
      },
      { method: 'post', action: `/projects/settings/${projectId}` },
    )
  }, []) // eslint-disable-line

  useEffect(() => {
    if (!loadFetcher.data) return
    if (!shouldHandleLoadData(loadFetcher.data)) return

    if (loadFetcher.data?.intent === 'get-subscribers') {
      if (loadFetcher.data.success) {
        setTimeout(() => {
          setEmails(loadFetcher.data!.subscribers || [])
          setPagination((old) => ({
            ...old,
            total: loadFetcher.data!.subscribersCount || 0,
          }))
        }, 0)
      }
      setTimeout(() => setLoading(false), 0)
    }
  }, [loadFetcher.data, shouldHandleLoadData])

  useEffect(() => {
    if (!fetcher.data) return
    if (!shouldHandleFetcherData(fetcher.data)) return

    if (fetcher.data?.intent === 'add-subscriber') {
      if (fetcher.data.success && fetcher.data.subscriber) {
        setTimeout(
          () => setEmails((prev) => [...prev, fetcher.data!.subscriber!]),
          0,
        )
        toast.success(t('apiNotifications.userInvited'))
      } else if (fetcher.data.error) {
        toast.error(
          typeof fetcher.data.error === 'string'
            ? fetcher.data.error
            : t('apiNotifications.userInviteError'),
        )
      }
    }
  }, [fetcher.data, t, shouldHandleFetcherData])

  useEffect(() => {
    if (removeFetcher.state !== 'idle' || !removeFetcher.data) return
    if (!shouldHandleRemoveData(removeFetcher.data)) return

    if (removeFetcher.data?.intent === 'remove-subscriber') {
      if (removeFetcher.data.success) {
        const capturedId = removingEmailId.current
        setTimeout(() => {
          setEmails((prev) => _filter(prev, (s) => s.id !== capturedId))
          setShowDeleteModal(false)
          setEmailToRemove(null)
        }, 0)
        removingEmailId.current = null
      } else if (removeFetcher.data.error) {
        toast.error(
          typeof removeFetcher.data.error === 'string'
            ? removeFetcher.data.error
            : t('apiNotifications.somethingWentWrong'),
        )
      }
    }
  }, [removeFetcher.data, removeFetcher.state, t, shouldHandleRemoveData])

  const validate = () => {
    const allErrors: {
      email?: string
      reportFrequency?: string
    } = {}

    if (!isValidEmail(form.email)) {
      allErrors.email = t('auth.common.badEmailError')
    }

    const valid = _isEmpty(_keys(allErrors))

    setErrors(allErrors)
    setValidated(valid)
  }

  useEffect(() => {
    if (showModal) {
      setTimeout(() => validate(), 0)
    }
  }, [form]) // eslint-disable-line

  const handleInput = ({ target }: React.ChangeEvent<HTMLInputElement>) => {
    const value = target.type === 'checkbox' ? target.checked : target.value

    setForm((oldForm) => ({
      ...oldForm,
      [target.name]: value,
    }))
  }

  const onSubmit = () => {
    setShowModal(false)
    setBeenSubmitted(false)
    setErrors({})
    setValidated(false)

    fetcher.submit(
      {
        intent: 'add-subscriber',
        email: form.email,
        reportFrequency: form.reportFrequency,
      },
      { method: 'post', action: `/projects/settings/${projectId}` },
    )

    setTimeout(
      () =>
        setForm({
          email: '',
          reportFrequency: reportFrequencyForEmailsOptions[3].value,
        }),
      300,
    )
  }

  const handleSubmit = (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
    e.preventDefault()
    e.stopPropagation()

    setBeenSubmitted(true)
    if (validated) {
      onSubmit()
    } else {
      validate()
    }
  }

  const closeModal = () => {
    setShowModal(false)
    setBeenSubmitted(false)
    // a timeout is needed to prevent the flicker of data fields in the modal when closing
    setTimeout(
      () =>
        setForm({
          email: '',
          reportFrequency: reportFrequencyForEmailsOptions[3].value,
        }),
      300,
    )
    setErrors({})
  }

  const onRemove = (emailId: string) => {
    if (isDeleting) {
      return
    }

    removingEmailId.current = emailId
    removeFetcher.submit(
      { intent: 'remove-subscriber', subscriberId: emailId },
      { method: 'post', action: `/projects/settings/${projectId}` },
    )
  }

  return (
    <div>
      <div className='mb-4 flex flex-col items-start justify-between gap-y-2 sm:flex-row sm:items-center'>
        <div>
          <Text as='h3' size='lg' weight='bold'>
            {t('project.emails.title')}
          </Text>
          <Text
            as='p'
            size='sm'
            colour='secondary'
            className='mt-1 max-w-prose'
          >
            {t('project.emails.description')}
          </Text>
        </div>
        <Button size='xs' type='button' onClick={() => setShowModal(true)}>
          <EnvelopeSimpleIcon className='mr-1 size-4' />
          {t('project.emails.add')}
        </Button>
      </div>
      <div>
        {loading ? (
          <div className='flex justify-center py-8'>
            <Loader />
          </div>
        ) : _isEmpty(emails) ? (
          <NoSubscribers onAdd={() => setShowModal(true)} />
        ) : (
          <div className='overflow-hidden rounded-lg border border-gray-200 dark:border-slate-800'>
            <table className='min-w-full divide-y divide-gray-200 dark:divide-slate-800'>
              <thead className='bg-gray-50 dark:bg-slate-900'>
                <tr>
                  <th
                    scope='col'
                    className='px-4 py-3 text-left text-xs font-bold tracking-wider text-gray-900 uppercase dark:text-white'
                  >
                    {t('auth.common.email')}
                  </th>
                  <th
                    scope='col'
                    className='px-4 py-3 text-left text-xs font-bold tracking-wider text-gray-900 uppercase dark:text-white'
                  >
                    {t('auth.common.addedOn')}
                  </th>
                  <th scope='col' aria-label={t('ariaLabels.actions')} />
                </tr>
              </thead>
              <tbody className='divide-y divide-gray-200 bg-white dark:divide-slate-800 dark:bg-slate-950'>
                {_map(emails, (email) => (
                  <EmailList
                    data={email}
                    key={email.id}
                    onRemove={() => {
                      setEmailToRemove(email)
                      setShowDeleteModal(true)
                    }}
                    setEmails={setEmails}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Modal
        onClose={closeModal}
        customButtons={
          <button
            type='button'
            className='inline-flex w-full justify-center rounded-md border border-transparent bg-indigo-600 px-4 py-2 text-base font-medium text-white hover:bg-indigo-700 sm:ml-3 sm:w-auto sm:text-sm'
            onClick={handleSubmit}
          >
            {t('project.emails.add')}
          </button>
        }
        closeText={t('common.cancel')}
        message={
          <ModalMessage
            form={form}
            setForm={setForm}
            handleInput={handleInput}
            errors={errors}
            beenSubmitted={beenSubmitted}
          />
        }
        isOpened={showModal}
      />

      <Modal
        onClose={() => {
          setShowDeleteModal(false)
          setEmailToRemove(null)
        }}
        onSubmit={() => {
          if (!emailToRemove) return
          onRemove(emailToRemove.id)
        }}
        submitText={t('common.yes')}
        type='confirmed'
        closeText={t('common.no')}
        title={t('project.settings.removeUser', { user: emailToRemove?.email })}
        message={t('project.settings.removeReportConfirm')}
        isOpened={showDeleteModal}
        isLoading={isDeleting}
      />
    </div>
  )
}

export default Emails
