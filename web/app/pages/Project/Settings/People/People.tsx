import {
  Menu,
  MenuButton,
  MenuItem,
  MenuItems,
  Transition,
} from '@headlessui/react'
import dayjs from 'dayjs'
import _filter from 'lodash/filter'
import _isEmpty from 'lodash/isEmpty'
import _keys from 'lodash/keys'
import _map from 'lodash/map'
import {
  TrashIcon,
  UserCirclePlusIcon,
  CaretDownIcon,
  CheckIcon,
} from '@phosphor-icons/react'
import React, { Fragment, useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useFetcher } from 'react-router'
import { toast } from 'sonner'
import { useDeduplicateFetcherResponse } from '~/hooks/useDeduplicateFetcherResponse'
import { roles, INVITATION_EXPIRES_IN, isSelfhosted } from '~/lib/constants'
import { Role } from '~/lib/models/Organisation'
import { Project, ShareOwnerProject } from '~/lib/models/Project'
import PaidFeature from '~/modals/PaidFeature'
import { useAuth } from '~/providers/AuthProvider'
import { ProjectSettingsActionData } from '~/routes/projects.settings.$id'
import { Badge } from '~/ui/Badge'
import Button from '~/ui/Button'
import Input from '~/ui/Input'
import Modal from '~/ui/Modal'
import { RadioCardGroup } from '~/ui/RadioCardGroup'
import { Text } from '~/ui/Text'
import { cn } from '~/utils/generic'
import { isValidEmail } from '~/utils/validator'

const NoPeople = ({ onInvite }: { onInvite: () => void }) => {
  const { t } = useTranslation('common')

  return (
    <div className='mt-6 rounded-lg border border-dashed border-gray-300 bg-gray-50/40 p-8 text-center dark:border-slate-700 dark:bg-slate-900/30'>
      <div className='mx-auto flex size-12 items-center justify-center rounded-lg bg-white ring-1 ring-gray-200 ring-inset dark:bg-slate-950 dark:ring-slate-700'>
        <UserCirclePlusIcon
          className='size-6 text-slate-500 dark:text-slate-400'
          weight='duotone'
        />
      </div>
      <Text as='p' size='base' weight='semibold' className='mt-4'>
        {t('project.settings.peopleEmptyTitle')}
      </Text>
      <Text
        as='p'
        size='sm'
        colour='secondary'
        className='mx-auto mt-1 max-w-md'
      >
        {t('project.settings.peopleEmptyDescription')}
      </Text>
      <div className='mt-5 flex justify-center'>
        <Button onClick={onInvite}>
          <span className='inline-flex items-center gap-1'>
            <UserCirclePlusIcon className='size-4' aria-hidden />
            {t('project.settings.invite')}
          </span>
        </Button>
      </div>
    </div>
  )
}

interface TableUserRowProps {
  data: ShareOwnerProject
  onRemove: () => void
  onRoleUpdated: (shareId: string, role: string) => void
  language: string
  authedUserEmail: string | undefined
  projectId: string
}

const TableUserRow = ({
  data,
  onRemove,
  onRoleUpdated,
  language,
  authedUserEmail,
  projectId,
}: TableUserRowProps) => {
  const { t } = useTranslation('common')
  const fetcher = useFetcher<ProjectSettingsActionData>()
  const shouldHandleFetcherData =
    useDeduplicateFetcherResponse<ProjectSettingsActionData>()
  const { id, created, confirmed, role, user } = data || {}

  useEffect(() => {
    if (fetcher.state !== 'idle' || !fetcher.data) return
    if (!shouldHandleFetcherData(fetcher.data)) return

    if (fetcher.data.intent === 'change-share-role') {
      if (fetcher.data.success) {
        if (fetcher.data.shareId && fetcher.data.role) {
          onRoleUpdated(fetcher.data.shareId, fetcher.data.role)
        }
        toast.success(t('apiNotifications.roleUpdated'))
      } else if (fetcher.data.error) {
        toast.error(fetcher.data.error)
      }
    }
  }, [fetcher.state, fetcher.data, onRoleUpdated, t, shouldHandleFetcherData])

  const changeRole = (newRole: string) => {
    if (newRole === role || fetcher.state !== 'idle') return

    fetcher.submit(
      { intent: 'change-share-role', shareId: id, role: newRole },
      { method: 'POST', action: `/projects/settings/${projectId}` },
    )
  }

  return (
    <tr className='bg-white hover:bg-gray-50 dark:bg-slate-950 dark:hover:bg-slate-900/50'>
      <td className='px-4 py-3 text-sm whitespace-nowrap text-gray-900 dark:text-gray-100'>
        {user?.email || t('common.notAvailable')}
      </td>
      <td className='px-4 py-3 text-sm whitespace-nowrap text-gray-900 dark:text-gray-100'>
        {language === 'en'
          ? dayjs(created).locale(language).format('MMMM D, YYYY')
          : dayjs(created).locale(language).format('D MMMM, YYYY')}
      </td>
      <td className='px-4 py-3 text-right text-sm whitespace-nowrap'>
        {confirmed ? (
          <Menu as='div' className='relative inline-block text-left'>
            {({ open }) => (
              <>
                <MenuButton
                  disabled={user?.email === authedUserEmail}
                  className='inline-flex items-center rounded-full border border-gray-200 bg-white py-0.5 pr-1 pl-2 text-sm leading-5 font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-80 dark:border-slate-700/80 dark:bg-slate-900 dark:text-gray-50 dark:hover:bg-slate-800'
                >
                  {t(`project.settings.roles.${role}.name`)}
                  <CaretDownIcon
                    className={cn(
                      'ml-0.5 h-4 w-4 transform-gpu transition-transform',
                      { 'rotate-180': open },
                    )}
                    aria-hidden='true'
                  />
                </MenuButton>
                <Transition
                  show={open}
                  as={Fragment}
                  enter='transition ease-out duration-100'
                  enterFrom='transform opacity-0 scale-95'
                  enterTo='transform opacity-100 scale-100'
                  leave='transition ease-in duration-75'
                  leaveFrom='transform opacity-100 scale-100'
                  leaveTo='transform opacity-0 scale-95'
                >
                  <MenuItems
                    static
                    anchor={{ to: 'bottom end', offset: 8 }}
                    modal={false}
                    className='z-50 w-72 rounded-lg bg-white p-1 shadow-md ring-1 ring-black/5 focus:outline-hidden dark:bg-slate-900 dark:ring-white/10'
                  >
                    {_map(roles, (itRole) => (
                      <MenuItem key={itRole}>
                        <button
                          type='button'
                          onClick={() => changeRole(itRole)}
                          className='flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left transition-colors hover:bg-gray-100 dark:hover:bg-slate-800'
                        >
                          <div>
                            <Text
                              as='p'
                              size='sm'
                              weight='semibold'
                              className='text-gray-900 dark:text-gray-100'
                            >
                              {t(`project.settings.roles.${itRole}.name`)}
                            </Text>
                            <Text
                              as='p'
                              size='sm'
                              colour='secondary'
                              className='mt-0.5'
                            >
                              {t(`project.settings.roles.${itRole}.shortDesc`)}
                            </Text>
                          </div>
                          {role === itRole ? (
                            <CheckIcon className='ml-2 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-500' />
                          ) : null}
                        </button>
                      </MenuItem>
                    ))}
                    <div className='my-1 border-t border-gray-200 dark:border-slate-700' />
                    <MenuItem>
                      <button
                        type='button'
                        onClick={onRemove}
                        className='flex w-full items-center rounded-md px-3 py-2.5 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-500 dark:hover:bg-red-500/10'
                      >
                        {t('project.settings.removeMember')}
                      </button>
                    </MenuItem>
                  </MenuItems>
                </Transition>
              </>
            )}
          </Menu>
        ) : (
          <div className='flex items-center justify-end'>
            <Badge
              colour='yellow'
              className='mr-3'
              label={t('common.pending')}
            />
            <Button variant='white' size='xs' type='button' onClick={onRemove}>
              <TrashIcon className='h-4 w-4' />
            </Button>
          </div>
        )}
      </td>
    </tr>
  )
}

interface PeopleProps {
  project: Project
}

const People = ({ project }: PeopleProps) => {
  const { user: currentUser } = useAuth()
  const fetcher = useFetcher<ProjectSettingsActionData>()
  const { id, name, share } = project

  const [showModal, setShowModal] = useState(false)
  const [isPaidFeatureOpened, setIsPaidFeatureOpened] = useState(false)
  const {
    t,
    i18n: { language },
  } = useTranslation('common')
  const [form, setForm] = useState<{
    email: string
    role: Role
  }>({
    email: '',
    role: 'viewer',
  })
  const [beenSubmitted, setBeenSubmitted] = useState(false)
  const [errors, setErrors] = useState<{
    email?: string
    role?: string
  }>({})
  const [validated, setValidated] = useState(false)
  const shouldHandleFetcherData =
    useDeduplicateFetcherResponse<ProjectSettingsActionData>()
  const [members, setMembers] = useState<ShareOwnerProject[]>(() => share || [])

  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [memberToRemove, setMemberToRemove] =
    useState<ShareOwnerProject | null>(null)

  const isSubmitting = fetcher.state !== 'idle'

  useEffect(() => {
    setMembers(share || [])
  }, [share])

  useEffect(() => {
    if (fetcher.state !== 'idle' || !fetcher.data) return
    if (!shouldHandleFetcherData(fetcher.data)) return

    if (fetcher.data.intent === 'share-project') {
      if (fetcher.data.success) {
        if (fetcher.data.share) {
          setMembers(fetcher.data.share)
        }
        toast.success(t('apiNotifications.userInvited'))
        setTimeout(() => {
          setShowModal(false)
          setBeenSubmitted(false)
          setErrors({})
          setValidated(false)
        }, 0)
        setTimeout(() => setForm({ email: '', role: 'viewer' }), 300)
      } else if (fetcher.data.error) {
        toast.error(fetcher.data.error)
      }
    } else if (fetcher.data.intent === 'delete-share-user') {
      if (fetcher.data.success) {
        const removedShareId = fetcher.data.shareId || memberToRemove?.id
        if (removedShareId) {
          setMembers((current) =>
            _filter(current, (member) => member.id !== removedShareId),
          )
        }
        toast.success(t('apiNotifications.userRemoved'))
        setTimeout(() => {
          setShowDeleteModal(false)
          setMemberToRemove(null)
        }, 0)
      } else if (fetcher.data.error) {
        toast.error(fetcher.data.error)
      }
    }
  }, [
    fetcher.state,
    fetcher.data,
    memberToRemove?.id,
    t,
    shouldHandleFetcherData,
  ])

  const validate = () => {
    const allErrors: {
      email?: string
      role?: string
    } = {}

    if (!isValidEmail(form.email)) {
      allErrors.email = t('auth.common.badEmailError')
    }

    if (_isEmpty(form.role)) {
      allErrors.role = t('project.settings.errorNoRole')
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
    fetcher.submit(
      { intent: 'share-project', email: form.email, role: form.role },
      { method: 'POST', action: `/projects/settings/${id}` },
    )
  }

  const handleSubmit = (e: React.MouseEvent<HTMLButtonElement>) => {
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
    setTimeout(() => setForm({ email: '', role: 'viewer' }), 300)
    setErrors({})
  }

  const onRemove = (member: ShareOwnerProject) => {
    fetcher.submit(
      { intent: 'delete-share-user', shareId: member.id },
      { method: 'POST', action: `/projects/settings/${id}` },
    )
  }

  return (
    <div>
      <div className='mb-4 flex flex-col items-start justify-between gap-y-2 sm:flex-row sm:items-center'>
        <div>
          <Text as='h3' size='lg' weight='bold'>
            {t('project.settings.people')}
          </Text>
          <Text
            as='p'
            size='sm'
            colour='secondary'
            className='mt-1 max-w-prose'
          >
            {t('project.settings.inviteCoworkers')}
          </Text>
        </div>
        <Button size='xs' type='button' onClick={() => setShowModal(true)}>
          <UserCirclePlusIcon className='mr-1 size-4' />
          {t('project.settings.invite')}
        </Button>
      </div>
      <div>
        {_isEmpty(members) ? (
          <NoPeople onInvite={() => setShowModal(true)} />
        ) : (
          <div className='overflow-hidden rounded-lg border border-gray-200 dark:border-slate-800'>
            <table className='min-w-full divide-y divide-gray-200 dark:divide-slate-800'>
              <thead className='bg-gray-50 dark:bg-slate-900'>
                <tr>
                  <th
                    scope='col'
                    className='px-4 py-3 text-left text-xs font-semibold tracking-wider text-gray-900 uppercase dark:text-white'
                  >
                    {t('auth.common.email')}
                  </th>
                  <th
                    scope='col'
                    className='px-4 py-3 text-left text-xs font-semibold tracking-wider text-gray-900 uppercase dark:text-white'
                  >
                    {t('profileSettings.sharedTable.joinedOn')}
                  </th>
                  <th scope='col' aria-label={t('ariaLabels.actions')} />
                </tr>
              </thead>
              <tbody className='divide-y divide-gray-200 bg-white dark:divide-slate-800 dark:bg-slate-950'>
                {_map(members, (data) => (
                  <TableUserRow
                    data={data}
                    key={data.id}
                    onRemove={() => {
                      setMemberToRemove(data)
                      setShowDeleteModal(true)
                    }}
                    language={language}
                    authedUserEmail={currentUser?.email}
                    projectId={id}
                    onRoleUpdated={(shareId, role) => {
                      setMembers((current) =>
                        _map(current, (member) =>
                          member.id === shareId ? { ...member, role } : member,
                        ),
                      )
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <PaidFeature
        isOpened={isPaidFeatureOpened}
        onClose={() => setIsPaidFeatureOpened(false)}
      />
      <Modal
        onClose={() => {
          setShowDeleteModal(false)
          setMemberToRemove(null)
        }}
        onSubmit={() => {
          if (!memberToRemove) return
          onRemove(memberToRemove)
        }}
        submitText={t('common.yes')}
        type='confirmed'
        closeText={t('common.no')}
        title={t('project.settings.removeUser', {
          user: memberToRemove?.user?.email,
        })}
        message={t('project.settings.removeConfirm')}
        isOpened={showDeleteModal}
        isLoading={
          isSubmitting
            ? fetcher.formData?.get('intent') === 'delete-share-user'
            : undefined
        }
      />
      <Modal
        onClose={closeModal}
        customButtons={
          <Button
            size='lg'
            onClick={handleSubmit}
            className='w-full justify-center sm:ml-3 sm:w-auto'
          >
            {t('common.invite')}
          </Button>
        }
        closeText={t('common.cancel')}
        message={
          <div>
            <Text as='h2' size='xl' weight='bold' colour='secondary'>
              {t('project.settings.inviteTo', { project: name })}
            </Text>
            <Text as='p' colour='secondary' className='mt-2'>
              {t(
                isSelfhosted
                  ? 'project.settings.inviteDescSelfhosted'
                  : 'project.settings.inviteDesc',
              )}
            </Text>
            <Text as='p' colour='secondary' className='mt-2'>
              {t('project.settings.inviteExpity', {
                amount: INVITATION_EXPIRES_IN,
              })}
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
            <RadioCardGroup<'admin' | 'viewer'>
              name='role'
              label={t('project.settings.role')}
              className='mt-4'
              value={(form.role as 'admin' | 'viewer') || null}
              onChange={(role) => setForm((prev) => ({ ...prev, role }))}
              error={errors.role}
              options={[
                {
                  value: 'admin',
                  label: t('project.settings.roles.admin.name'),
                  description: t('project.settings.roles.admin.desc'),
                },
                {
                  value: 'viewer',
                  label: t('project.settings.roles.viewer.name'),
                  description: t('project.settings.roles.viewer.desc'),
                },
              ]}
            />
          </div>
        }
        isOpened={showModal}
      />
    </div>
  )
}

export default People
