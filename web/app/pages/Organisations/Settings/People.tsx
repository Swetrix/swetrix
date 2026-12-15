import cx from 'clsx'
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
  UsersThreeIcon,
  CaretDownIcon,
  CheckIcon,
} from '@phosphor-icons/react'
import React, { Fragment, useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useFetcher } from 'react-router'
import { toast } from 'sonner'

import { useDeduplicateFetcherResponse } from '~/hooks/useDeduplicateFetcherResponse'
import { roles, INVITATION_EXPIRES_IN } from '~/lib/constants'
import { DetailedOrganisation, Role } from '~/lib/models/Organisation'
import { useAuth } from '~/providers/AuthProvider'
import type { OrganisationSettingsActionData } from '~/routes/organisations.$id'
import { Badge } from '~/ui/Badge'
import Button from '~/ui/Button'
import Input from '~/ui/Input'
import Modal from '~/ui/Modal'
import { RadioCardGroup } from '~/ui/RadioCardGroup'
import { Text } from '~/ui/Text'
import { isValidEmail } from '~/utils/validator'

type InviteRole = Exclude<Role, 'owner'>

const NoPeople = ({ onInvite }: { onInvite: () => void }) => {
  const { t } = useTranslation('common')

  return (
    <div className='mt-6 rounded-lg border border-dashed border-gray-300 bg-gray-50/40 p-8 text-center dark:border-slate-700 dark:bg-slate-900/30'>
      <div className='mx-auto flex size-12 items-center justify-center rounded-lg bg-white ring-1 ring-gray-200 ring-inset dark:bg-slate-950 dark:ring-slate-700'>
        <UsersThreeIcon
          className='size-6 text-slate-500 dark:text-slate-400'
          weight='duotone'
        />
      </div>
      <Text as='p' size='base' weight='semibold' className='mt-4'>
        {t('organisations.peopleEmptyTitle')}
      </Text>
      <Text
        as='p'
        size='sm'
        colour='secondary'
        className='mx-auto mt-1 max-w-md'
      >
        {t('organisations.peopleEmptyDescription')}
      </Text>
      <div className='mt-5 flex justify-center'>
        <Button onClick={onInvite}>
          <span className='inline-flex items-center gap-1'>
            <UserCirclePlusIcon className='size-4' aria-hidden='true' />
            {t('project.settings.invite')}
          </span>
        </Button>
      </div>
    </div>
  )
}

interface UsersListProps {
  members: DetailedOrganisation['members']
  onRemove: (member: DetailedOrganisation['members'][number]) => void
  fetcher: ReturnType<typeof useFetcher<OrganisationSettingsActionData>>
}

const UsersList = ({ members, onRemove, fetcher }: UsersListProps) => {
  const {
    t,
    i18n: { language },
  } = useTranslation('common')
  const { user } = useAuth()

  const changeRole = (memberId: string, currentRole: Role, newRole: Role) => {
    if (newRole === currentRole || fetcher.state !== 'idle') return

    const formData = new FormData()
    formData.set('intent', 'update-member-role')
    formData.set('memberId', memberId)
    formData.set('role', newRole)
    fetcher.submit(formData, { method: 'post' })
  }

  return members.map((member) => (
    <tr
      key={member.id}
      className='bg-white hover:bg-gray-50 dark:bg-slate-950 dark:hover:bg-slate-900/50'
    >
      <td className='px-4 py-3 text-sm whitespace-nowrap text-gray-900 dark:text-gray-100'>
        {member.user.email}
      </td>
      <td className='px-4 py-3 text-sm whitespace-nowrap text-gray-900 dark:text-gray-100'>
        {language === 'en'
          ? dayjs(member.created).locale(language).format('MMMM D, YYYY')
          : dayjs(member.created).locale(language).format('D MMMM, YYYY')}
      </td>
      <td className='px-4 py-3 text-sm whitespace-nowrap'>
        <Badge
          colour={member.confirmed ? 'slate' : 'yellow'}
          label={member.confirmed ? t('common.active') : t('common.pending')}
        />
      </td>
      <td className='px-4 py-3 text-sm whitespace-nowrap'>
        {member.confirmed &&
        typeof member.user.isTwoFactorAuthenticationEnabled === 'boolean' ? (
          <Badge
            colour={
              member.user.isTwoFactorAuthenticationEnabled ? 'green' : 'slate'
            }
            label={
              member.user.isTwoFactorAuthenticationEnabled
                ? t('organisations.twoFactorEnabled')
                : t('organisations.twoFactorOff')
            }
          />
        ) : (
          <span aria-label={t('common.unknown')}>—</span>
        )}
      </td>
      <td className='px-4 py-3 text-right text-sm whitespace-nowrap'>
        {member.confirmed ? (
          <Menu as='div' className='relative inline-block text-left'>
            {({ open }) => (
              <>
                <MenuButton
                  disabled={
                    member.user.email === user?.email || member.role === 'owner'
                  }
                  className='inline-flex items-center rounded-full border border-gray-200 bg-white py-0.5 pr-1 pl-2 text-sm leading-5 font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-80 dark:border-slate-700/80 dark:bg-slate-900 dark:text-gray-50 dark:hover:bg-slate-800'
                >
                  {t(`organisations.role.${member.role}.name`)}
                  <CaretDownIcon
                    className={cx(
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
                          onClick={() =>
                            changeRole(member.id, member.role, itRole)
                          }
                          className='flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left transition-colors hover:bg-gray-100 dark:hover:bg-slate-800'
                        >
                          <div>
                            <Text
                              as='p'
                              size='sm'
                              weight='semibold'
                              className='text-gray-900 dark:text-gray-100'
                            >
                              {t(`organisations.role.${itRole}.name`)}
                            </Text>
                            <Text
                              as='p'
                              size='sm'
                              colour='secondary'
                              className='mt-0.5'
                            >
                              {t(`organisations.role.${itRole}.desc`)}
                            </Text>
                          </div>
                          {member.role === itRole ? (
                            <CheckIcon className='ml-2 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-500' />
                          ) : null}
                        </button>
                      </MenuItem>
                    ))}
                    <div className='my-1 border-t border-gray-200 dark:border-slate-700' />
                    <MenuItem>
                      <button
                        type='button'
                        onClick={() => onRemove(member)}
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
            <span className='mr-3'>
              {t(`organisations.role.${member.role}.name`)}
            </span>
            <Button
              variant='white'
              size='xs'
              type='button'
              onClick={() => onRemove(member)}
              aria-label={t('project.settings.removeUser', {
                user: member.user.email,
              })}
            >
              <TrashIcon className='h-4 w-4' aria-hidden='true' />
            </Button>
          </div>
        )}
      </td>
    </tr>
  ))
}

interface PeopleProps {
  organisation: DetailedOrganisation
}

const People = ({ organisation }: PeopleProps) => {
  const [showModal, setShowModal] = useState(false)
  const { t } = useTranslation('common')
  const fetcher = useFetcher<OrganisationSettingsActionData>()

  const [form, setForm] = useState<{
    email: string
    role: InviteRole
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
    useDeduplicateFetcherResponse<OrganisationSettingsActionData>()

  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [memberToRemove, setMemberToRemove] = useState<
    DetailedOrganisation['members'][number] | null
  >(null)
  const memberIdToRemove = useRef<string | null>(null)

  const { name, members: organisationMembers } = organisation
  const [members, setMembers] = useState<DetailedOrganisation['members']>(
    () => organisationMembers,
  )

  const isSubmitting = fetcher.state === 'submitting'
  const isDeleting =
    isSubmitting && fetcher.formData?.get('intent') === 'remove-member'

  useEffect(() => {
    setMembers(organisationMembers)
  }, [organisationMembers])

  const closeModal = () => {
    setShowModal(false)
    setTimeout(() => setForm({ email: '', role: 'viewer' }), 300)
    setErrors({})
    setBeenSubmitted(false)
  }

  const closeRemoveUserModal = () => {
    setShowDeleteModal(false)
    setTimeout(() => setMemberToRemove(null), 300)
  }

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!fetcher.data) return
    if (!shouldHandleFetcherData(fetcher.data)) return

    if (fetcher.data?.success) {
      const { intent } = fetcher.data
      if (intent === 'invite-member') {
        toast.success(t('apiNotifications.userInvited'))
        closeModal()
      } else if (intent === 'remove-member') {
        const removedMemberId =
          fetcher.data.memberId ||
          fetcher.formData?.get('memberId')?.toString() ||
          memberIdToRemove.current
        if (removedMemberId) {
          setMembers((current) =>
            _filter(current, (member) => member.id !== removedMemberId),
          )
        }
        memberIdToRemove.current = null
        toast.success(t('apiNotifications.orgUserRemoved'))
        closeRemoveUserModal()
      } else if (intent === 'update-member-role') {
        if (fetcher.data.memberId && fetcher.data.role) {
          setMembers((current) =>
            _map(current, (member) =>
              member.id === fetcher.data!.memberId
                ? { ...member, role: fetcher.data!.role as Role }
                : member,
            ),
          )
        }
        toast.success(t('apiNotifications.roleUpdated'))
      }
    } else if (fetcher.data?.error) {
      if (fetcher.data.intent === 'remove-member') {
        memberIdToRemove.current = null
      }
      toast.error(fetcher.data.error)
    }
  }, [fetcher.data, fetcher.formData, t, shouldHandleFetcherData])
  /* eslint-enable react-hooks/set-state-in-effect */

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

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (showModal) {
      validate()
    }
  }, [form]) // eslint-disable-line react-hooks/exhaustive-deps
  /* eslint-enable react-hooks/set-state-in-effect */

  const handleInput = ({ target }: React.ChangeEvent<HTMLInputElement>) => {
    const value = target.type === 'checkbox' ? target.checked : target.value

    setForm((oldForm) => ({
      ...oldForm,
      [target.name]: value,
    }))
  }

  const onInviteToOrganisation = () => {
    const formData = new FormData()
    formData.set('intent', 'invite-member')
    formData.set('email', form.email)
    formData.set('role', form.role)
    fetcher.submit(formData, { method: 'post' })
  }

  const handleSubmit = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()

    setBeenSubmitted(true)
    if (validated) {
      onInviteToOrganisation()
    } else {
      validate()
    }
  }

  const onRemove = (memberId: string) => {
    memberIdToRemove.current = memberId
    const formData = new FormData()
    formData.set('intent', 'remove-member')
    formData.set('memberId', memberId)
    fetcher.submit(formData, { method: 'post' })
  }

  return (
    <div className='mt-6 mb-6'>
      <div className='mb-3 flex items-center justify-between'>
        <div>
          <Text as='h3' size='lg' weight='bold' className='mt-2'>
            {t('project.settings.people')}
          </Text>
          <Text as='p' size='sm' colour='secondary'>
            {t('project.settings.inviteCoworkers')}
          </Text>
        </div>
        <Button
          className='h-8 pl-2'
          type='button'
          onClick={() => setShowModal(true)}
        >
          <>
            <UserCirclePlusIcon className='mr-1 h-5 w-5' />
            {t('project.settings.invite')}
          </>
        </Button>
      </div>
      <div>
        {_isEmpty(members) ? (
          <NoPeople onInvite={() => setShowModal(true)} />
        ) : (
          <div className='overflow-x-auto rounded-lg border border-gray-200 dark:border-slate-800'>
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
                    {t('organisations.addedOn')}
                  </th>
                  <th
                    scope='col'
                    className='px-4 py-3 text-left text-xs font-semibold tracking-wider text-gray-900 uppercase dark:text-white'
                  >
                    {t('common.status')}
                  </th>
                  <th
                    scope='col'
                    className='px-4 py-3 text-left text-xs font-semibold tracking-wider text-gray-900 uppercase dark:text-white'
                  >
                    {t('organisations.twoFactor')}
                  </th>
                  <th
                    scope='col'
                    className='px-4 py-3 text-right text-xs font-semibold tracking-wider text-gray-900 uppercase dark:text-white'
                  >
                    {t('project.settings.role')}
                  </th>
                </tr>
              </thead>
              <tbody className='divide-y divide-gray-200 bg-white dark:divide-slate-800 dark:bg-slate-950'>
                <UsersList
                  members={members}
                  onRemove={(member) => {
                    setMemberToRemove(member)
                    memberIdToRemove.current = member.id
                    setShowDeleteModal(true)
                  }}
                  fetcher={fetcher}
                />
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Modal
        onClose={closeRemoveUserModal}
        onSubmit={() => {
          if (!memberToRemove) return
          onRemove(memberToRemove.id)
          closeRemoveUserModal()
        }}
        submitText={t('common.yes')}
        type='confirmed'
        closeText={t('common.no')}
        title={t('project.settings.removeUser', {
          user: memberToRemove?.user.email,
        })}
        message={t('project.settings.removeConfirm')}
        isOpened={showDeleteModal}
        isLoading={isDeleting}
      />
      <Modal
        onClose={closeModal}
        customButtons={
          <button
            type='button'
            className='inline-flex w-full justify-center rounded-md border border-transparent bg-indigo-600 px-4 py-2 text-base font-medium text-white hover:bg-indigo-700 sm:ml-3 sm:w-auto sm:text-sm'
            onClick={handleSubmit}
          >
            {t('common.invite')}
          </button>
        }
        closeText={t('common.cancel')}
        message={
          <div>
            <Text as='h2' size='xl' weight='bold' colour='secondary'>
              {t('organisations.invite.title', {
                organisation: name,
              })}
            </Text>
            <Text as='p' colour='secondary' className='mt-2'>
              {t('organisations.invite.desc', {
                expiresIn: INVITATION_EXPIRES_IN,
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
            <RadioCardGroup<InviteRole>
              name='role'
              label={t('project.settings.role')}
              className='mt-4'
              value={form.role || null}
              onChange={(role) => setForm((prev) => ({ ...prev, role }))}
              error={errors.role}
              options={[
                {
                  value: 'admin',
                  label: t('organisations.role.admin.name'),
                  description: t('organisations.role.admin.desc'),
                },
                {
                  value: 'viewer',
                  label: t('organisations.role.viewer.name'),
                  description: t('organisations.role.viewer.desc'),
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
