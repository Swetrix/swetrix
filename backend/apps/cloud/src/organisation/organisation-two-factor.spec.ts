jest.mock('../common/constants', () => ({}))
jest.mock('../common/utils', () => ({}))
jest.mock('../user/user.service', () => ({ UserService: class {} }))
jest.mock('../project/project.service', () => ({ ProjectService: class {} }))
jest.mock('../mailer/mailer.service', () => ({ MailerService: class {} }))
jest.mock('../auth/decorators', () => ({ Auth: () => () => {} }))

import { ForbiddenException } from '@nestjs/common'
import { validate } from 'class-validator'
import { In } from 'typeorm'
import { OrganisationController } from './organisation.controller'
import { OrganisationService } from './organisation.service'
import {
  OrganisationMember,
  OrganisationRole,
} from './entity/organisation-member.entity'
import { Organisation } from './entity/organisation.entity'
import { OrganisationTwoFactorPolicyChange } from './entity/organisation-two-factor-policy-change.entity'
import { UpdateOrganisationDTO } from './dto/organisation.dto'

const setup = () => {
  const findMembership = jest.fn()
  const findMemberships = jest.fn()
  const history = jest.fn().mockResolvedValue([])
  const insert = jest.fn()
  const update = jest.fn()
  const findOne = jest.fn()
  const transaction = jest.fn((run) =>
    run({ findOne: findMembership, insert, update, findOneByOrFail: findOne }),
  )
  const service = new OrganisationService(
    { findOne, manager: { transaction, find: history } } as any,
    { find: findMemberships, findOne: findMembership } as any,
  )
  const logger = { log: jest.fn() }
  const controller = new OrganisationController(
    service,
    undefined,
    undefined,
    undefined,
    logger as any,
    undefined,
    undefined,
  )
  return {
    controller,
    service,
    findMembership,
    findMemberships,
    findOne,
    update,
    insert,
    history,
    transaction,
  }
}

const manager = (enrolled: boolean, required: boolean) => ({
  organisation: {
    id: 'org',
    name: 'Team',
    requireTwoFactorAuthentication: required,
  },
  user: { isTwoFactorAuthenticationEnabled: enrolled },
})

it.each([true, false])(
  'requires an enrolled manager to set enforcement to %s',
  async (value) => {
    const { controller, findMembership, update, insert, transaction } = setup()
    findMembership.mockResolvedValue(manager(false, !value))
    await expect(
      controller.update(
        'org',
        { requireTwoFactorAuthentication: value },
        'user',
      ),
    ).rejects.toMatchObject({
      response: { code: 'ORGANISATION_2FA_REQUIRED', organisationName: 'Team' },
    })
    expect(update).not.toHaveBeenCalled()
    findMembership.mockResolvedValue(manager(true, !value))
    await controller.update(
      'org',
      { requireTwoFactorAuthentication: value },
      'user',
    )
    expect(findMembership).toHaveBeenCalledWith(
      OrganisationMember,
      expect.objectContaining({
        lock: { mode: 'pessimistic_write' },
        where: {
          confirmed: true,
          role: In([OrganisationRole.owner, OrganisationRole.admin]),
          user: { id: 'user' },
          organisation: { id: 'org' },
        },
      }),
    )
    expect(update).toHaveBeenCalledWith(Organisation, 'org', {
      requireTwoFactorAuthentication: value,
    })
    expect(insert).toHaveBeenCalledWith(OrganisationTwoFactorPolicyChange, {
      organisation: { id: 'org' },
      actor: { id: 'user' },
      required: value,
    })
    findMembership.mockResolvedValue(manager(true, value))
    await controller.update(
      'org',
      { requireTwoFactorAuthentication: value },
      'user',
    )
    expect(insert).toHaveBeenCalledTimes(1)
    expect(transaction).toHaveBeenCalledTimes(3)
  },
)

it('rejects callers without a confirmed manager membership and preserves policy on rename', async () => {
  const { controller, findMembership, update, insert } = setup()
  findMembership.mockResolvedValue(null)
  await expect(
    controller.update('org', { requireTwoFactorAuthentication: true }, 'user'),
  ).rejects.toThrow(ForbiddenException)
  expect(update).not.toHaveBeenCalled()
  findMembership.mockResolvedValue(manager(false, false))
  await controller.update('org', { name: ' New name ' }, 'user')
  expect(update).toHaveBeenCalledWith(Organisation, 'org', { name: 'New name' })
  expect(insert).not.toHaveBeenCalled()
})

it('limits the settings member list to disclosing enrollment for confirmed members', async () => {
  const { controller, findMembership, findOne } = setup()
  findMembership.mockResolvedValue(manager(true, true))
  findOne.mockResolvedValue({
    members: [true, false].map((confirmed) => ({
      confirmed,
      user: {
        email: 'member@example.com',
        isTwoFactorAuthenticationEnabled: false,
      },
    })),
  })
  const { members } = await controller.getOne('org', 'user')
  expect(members[0].user.isTwoFactorAuthenticationEnabled).toBe(false)
  expect(members[1].user).not.toHaveProperty('isTwoFactorAuthenticationEnabled')
  expect(findOne.mock.calls[0][0].select.members.user).toEqual({
    email: true,
    isTwoFactorAuthenticationEnabled: true,
  })
})

it('also enforces enrollment for owner-only actions and notification channels', async () => {
  const { service, findMembership, findMemberships } = setup()
  findMembership.mockResolvedValue(manager(false, true))
  findMemberships.mockResolvedValue([manager(false, true)])
  await expect(
    service.canManageOrganisation('org', 'user', { ownerOnly: true }),
  ).rejects.toThrow(ForbiddenException)
  expect(findMembership.mock.calls[0][0].where.role).toBe(
    OrganisationRole.owner,
  )
  await expect(service.getManagedOrganisationIds('user')).resolves.toEqual([])
  findMemberships.mockResolvedValue([manager(false, false)])
  await expect(service.getManagedOrganisationIds('user')).resolves.toEqual([
    'org',
  ])
})

it.each([null, 'false', 0])(
  'rejects non-boolean policy value %p',
  async (value) => {
    const dto = Object.assign(new UpdateOrganisationDTO(), {
      requireTwoFactorAuthentication: value,
    })
    expect(await validate(dto)).toHaveLength(1)
  },
)

it('limits history to the latest ten changes for the requested organisation and handles deleted actors', async () => {
  const { history, service } = setup()
  const created = new Date('2026-12-08T12:00:00Z')
  history.mockResolvedValue([
    { id: 20, required: false, created, actor: null },
    { id: 19, required: true, created, actor: { email: 'person@example.com' } },
  ])
  await expect(service.getTwoFactorPolicyChanges('org')).resolves.toEqual([
    { id: '20', required: false, created, actorEmail: null },
    { id: '19', required: true, created, actorEmail: 'person@example.com' },
  ])
  expect(history).toHaveBeenCalledWith(
    OrganisationTwoFactorPolicyChange,
    expect.objectContaining({
      where: { organisation: { id: 'org' } },
      order: { id: 'DESC' },
      take: 10,
      select: {
        id: true,
        created: true,
        required: true,
        actor: { email: true },
      },
    }),
  )
})
