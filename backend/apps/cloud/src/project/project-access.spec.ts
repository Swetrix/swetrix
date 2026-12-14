import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common'
import { validateSync } from 'class-validator'
import {
  ActionToken,
  ActionTokenType,
} from '../action-tokens/action-token.entity'
import { redis } from '../common/constants'
import { OrganisationTwoFactorRequiredException } from '../organisation/organisation-access'
import { UpdateProjectDto } from './dto'
import { Project, ProjectShare, Role } from './entity'
import { ProjectController } from './project.controller'
import { getProjectAccess, ProjectService } from './project.service'

jest.mock('../common/constants', () => ({
  isValidPID: () => true,
  getRedisProjectKey: (id: string) => id,
  redis: { del: jest.fn() },
}))
jest.mock('../common/integrations/clickhouse', () => ({}))
jest.mock('../user/user.service', () => ({}))
jest.mock('../mailer/mailer.service', () => ({}))
jest.mock('../common/utils', () => ({
  getIPFromHeaders: () => null,
  checkRateLimit: jest.fn(),
}))
jest.mock('./gsc.service', () => ({ parseBrandKeywords: jest.fn() }))
jest.mock('../analytics/analytics.service', () => ({}))
jest.mock('../organisation/organisation.service', () => ({}))
jest.mock('../pending-invitation/pending-invitation.service', () => ({}))
jest.mock('../common/analytics', () => ({}))

const pid = 'abcdefghijkl'
const transfer = { projectId: pid, email: 'recipient@example.org' }
const headers = { origin: 'https://example.org' }

function setup() {
  const manager = {
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    save: jest.fn().mockResolvedValue({ id: 'token' }),
  }
  const project = {
    id: pid,
    admin: { id: 'owner' },
    analyticsRetentionDays: 90,
    passwordHash: 'hash',
    captchaSecretKey: 'secret',
    share: [
      { id: 'share', confirmed: true, role: 'admin', user: { id: 'admin' } },
    ],
    organisation: {
      id: 'org',
      members: [
        { confirmed: true, role: 'admin', user: { id: 'org-admin' } },
        { confirmed: true, role: 'owner', user: { id: 'org-owner' } },
      ],
    },
  }
  const token = {
    id: 'token',
    action: ActionTokenType.TRANSFER_PROJECT,
    newValue: `${pid}:owner`,
    user: { id: 'recipient' },
  }
  const actions = {
    getActionToken: jest.fn().mockResolvedValue(token),
    createForUser: jest.fn().mockResolvedValue(token),
  }
  const mailer = { sendEmail: jest.fn() }
  const service: ProjectService = Object.assign(
    Object.create(ProjectService.prototype),
    {
      projectsRepository: {
        manager: { transaction: (fn) => fn(manager) },
        update: manager.update,
      },
      getFullProject: async () => project,
      findShare: jest.fn().mockResolvedValue(project.share),
      create: jest.fn(),
      createShare: jest.fn(),
      actionTokens: actions,
      mailerService: mailer,
    },
  )
  const users = {
    findOne: jest.fn(async ({ where }) =>
      where.id
        ? { id: where.id }
        : { id: 'recipient', email: transfer.email, sharedProjects: [] },
    ),
    isPaidTier: () => true,
    create: jest.fn(),
  }
  const controller = new ProjectController(
    service,
    users as any,
    { log: jest.fn() } as any,
    actions as any,
    mailer as any,
    null,
    null,
    {
      findByEmailAndProject: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: 'pending' }),
    } as any,
    null,
  )
  return { controller, manager, service, users, token }
}

beforeEach(() => jest.clearAllMocks())

it('reserves the owner role for the actual project owner', async () => {
  const { service } = setup()
  const project = await service.getFullProject(pid)
  expect(getProjectAccess(project, 'owner').role).toBe('owner')
  expect(getProjectAccess(project, 'org-owner').role).toBe('admin')
  expect(project.organisation.members[1].role).toBe('owner')
})

it.each(['admin', 'org-admin', 'org-owner'])(
  'prevents %s from performing owner actions',
  async (user) => {
    const { controller, manager, users } = setup()
    await expect(
      controller.transferProject(transfer, user, headers, ''),
    ).rejects.toBeInstanceOf(ForbiddenException)
    await expect(controller.reset(pid, user)).rejects.toBeInstanceOf(
      ForbiddenException,
    )
    await expect(
      controller.update(pid, { analyticsRetentionDays: 1 }, user, { user: {} }),
    ).rejects.toBeInstanceOf(ForbiddenException)
    await expect(
      controller.delete(pid, user, headers, ''),
    ).rejects.toBeInstanceOf(ForbiddenException)
    expect(users.findOne).not.toHaveBeenCalled()
    expect(manager.update).not.toHaveBeenCalled()
  },
)

it('requires an owner to meet the organisation policy before starting a transfer', async () => {
  const { controller, service, manager, users } = setup()
  const { organisation } = await service.getFullProject(pid)
  organisation.requireTwoFactorAuthentication = true
  organisation.members[1].user.id = 'owner'
  organisation.members[1].user.isTwoFactorAuthenticationEnabled = false

  await expect(
    controller.transferProject(transfer, 'owner', headers, ''),
  ).rejects.toBeInstanceOf(OrganisationTwoFactorRequiredException)
  expect(users.findOne).not.toHaveBeenCalled()
  expect(manager.update).not.toHaveBeenCalled()
})

it('only accepts whole retention days, zero or an omitted setting', () => {
  const errors = (analyticsRetentionDays: unknown) =>
    validateSync(
      Object.assign(new UpdateProjectDto(), { analyticsRetentionDays }),
    )
  for (const days of [undefined, 0, 1, 3650]) expect(errors(days)).toEqual([])
  for (const days of [null, false, '90', -1, 1.5, 3651]) {
    expect(errors(days)[0].property).toBe('analyticsRetentionDays')
  }
})

it.each([30, 0])('lets the owner save %i retention days', async (days) => {
  const { controller, manager } = setup()
  const settings = { analyticsRetentionDays: days }
  const result = await controller.update(pid, settings, 'owner', { user: {} })
  expect(result).toMatchObject(settings)
  expect(manager.update).toHaveBeenCalledWith(
    { id: pid, admin: { id: 'owner' } },
    settings,
  )
  expect(redis.del).toHaveBeenCalledWith(pid)
})

it('does not acknowledge a retention change after an ownership transfer', async () => {
  const { controller, manager } = setup()
  manager.update.mockResolvedValueOnce({ affected: 0 })
  await expect(
    controller.update(pid, { analyticsRetentionDays: 0 }, 'owner', {
      user: {},
    }),
  ).rejects.toBeInstanceOf(ConflictException)
})

it('prevents API key writes and excludes retention from unrelated updates', async () => {
  const { controller, manager } = setup()
  await expect(
    controller.update(pid, { analyticsRetentionDays: 1 }, 'owner', {
      user: { apiKeyAccess: { scopes: ['projects:write'] } as any },
    }),
  ).rejects.toBeInstanceOf(ForbiddenException)
  expect(manager.update).not.toHaveBeenCalled()
  const result = await controller.update(pid, { name: 'Site' }, 'admin', {
    user: {},
  })
  expect(result.organisationId).toBe('org')
  expect(result).not.toHaveProperty('organisation')
  expect(result).not.toHaveProperty('passwordHash')
  expect(manager.update.mock.calls[0][1]).not.toHaveProperty('organisation')
  expect(manager.update.mock.calls[0][1]).not.toHaveProperty(
    'analyticsRetentionDays',
  )
})

it('binds Cloud transfer links to the initiating owner and consumes them on confirmation', async () => {
  const { controller, manager, token } = setup()
  await controller.transferProject(transfer, 'owner', headers, '')
  expect(manager.save).toHaveBeenCalledWith(ActionToken, {
    action: token.action,
    user: token.user,
    newValue: token.newValue,
  })
  await controller.confirmTransferProject({ token: token.id })
  expect(manager.update).toHaveBeenLastCalledWith(
    Project,
    { id: pid, admin: { id: 'owner' }, isTransferring: true },
    { admin: token.user, isTransferring: false },
  )
  expect(manager.delete).toHaveBeenLastCalledWith(ActionToken, { id: token.id })
  expect(manager.save).toHaveBeenLastCalledWith(ProjectShare, {
    project: { id: pid },
    user: { id: 'owner' },
    confirmed: true,
    role: Role.admin,
  })
  expect(redis.del).toHaveBeenCalledWith(pid)
})

it('rejects old, changed-owner and superseded transfers', async () => {
  const { controller, manager, token } = setup()
  const confirm = () => controller.confirmTransferProject({ token: token.id })
  token.newValue = pid
  await expect(confirm()).rejects.toBeInstanceOf(BadRequestException)
  expect(manager.update).not.toHaveBeenCalled()
  token.newValue = `${pid}:previous-owner`
  manager.update.mockResolvedValueOnce({ affected: 0 })
  await expect(confirm()).rejects.toBeInstanceOf(BadRequestException)
  manager.delete.mockResolvedValueOnce({ affected: 0 })
  await expect(confirm()).rejects.toBeInstanceOf(BadRequestException)
  expect(manager.save).not.toHaveBeenCalled()
  expect(redis.del).not.toHaveBeenCalled()
})

it('checks the recipient on confirmation and the caller on cancellation', async () => {
  const { controller, manager, token, service } = setup()
  const { organisation } = await service.getFullProject(pid)
  organisation.requireTwoFactorAuthentication = true
  organisation.members[0].user.id = token.user.id
  organisation.members[0].user.isTwoFactorAuthenticationEnabled = false
  organisation.members[1].user.id = 'owner'
  organisation.members[1].user.isTwoFactorAuthenticationEnabled = true
  const query = { token: token.id }

  await expect(controller.confirmTransferProject(query)).rejects.toBeInstanceOf(
    OrganisationTwoFactorRequiredException,
  )
  await expect(
    controller.cancelTransferProject(query, token.user.id),
  ).rejects.toBeInstanceOf(OrganisationTwoFactorRequiredException)
  expect(manager.update).not.toHaveBeenCalled()
  expect(manager.delete).not.toHaveBeenCalled()

  await controller.cancelTransferProject(query, 'owner')
  expect(manager.update).toHaveBeenCalledWith(
    Project,
    { id: pid, admin: { id: 'owner' }, isTransferring: true },
    { isTransferring: false },
  )
  expect(manager.delete).toHaveBeenCalledWith(ActionToken, { id: token.id })
  expect(manager.save).not.toHaveBeenCalled()
})

it('allows the recipient to decline a transfer but rejects unrelated callers', async () => {
  const { controller, manager, token } = setup()
  const query = { token: token.id }
  await expect(
    controller.cancelTransferProject(query, 'admin'),
  ).rejects.toBeInstanceOf(ForbiddenException)
  expect(manager.update).not.toHaveBeenCalled()
  await controller.cancelTransferProject(query, token.user.id)
  expect(manager.delete).toHaveBeenCalledWith(ActionToken, { id: token.id })
})

it('keeps project secrets out of public views while a share is pending', async () => {
  const { controller, service } = setup()
  const project = await service.getFullProject(pid)
  project.public = true
  project.share[0].confirmed = false
  jest.spyOn(service, 'getPIDsWhereAnalyticsDataExists').mockResolvedValue([])
  jest.spyOn(service, 'getPIDsWhereErrorsDataExists').mockResolvedValue([])
  jest.spyOn(service, 'getPIDsWhereCaptchaDataExists').mockResolvedValue([])
  jest
    .spyOn(service, 'getPIDsWhereSessionReplayDataExists')
    .mockResolvedValue([])
  const result = await controller.getOne(pid, 'admin', {})
  expect(result).toHaveProperty('isProjectMember', false)
  expect(result).not.toHaveProperty('captchaSecretKey')
  expect(result).not.toHaveProperty('share')
})

it.each([true, false])(
  'limits share responses to collaborators (registered: %s)',
  async (registered) => {
    const { controller, service, users } = setup()
    if (!registered)
      users.findOne
        .mockResolvedValueOnce({ id: 'admin' })
        .mockResolvedValueOnce(null)
    const result = await controller.share(
      pid,
      { email: transfer.email, role: Role.viewer },
      'admin',
      headers,
      '',
    )
    expect(Object.keys(result)).toEqual(['id', 'share'])
    expect(service.findShare).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { project: { id: pid } },
        select: expect.objectContaining({ user: { id: true, email: true } }),
      }),
    )
  },
)

it('limits channel visibility to owners and confirmed managers', async () => {
  const query = {
    setFindOptions: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([{ id: pid }]),
  }
  const service: ProjectService = Object.assign(
    Object.create(ProjectService.prototype),
    { projectsRepository: { createQueryBuilder: () => query } },
  )
  const user = { id: 'manager' }
  expect(await service.getProjectIdsManageableByUser(user.id)).toEqual([pid])
  expect(query.andWhere).toHaveBeenCalledWith(
    expect.stringContaining('requireTwoFactorAuthentication'),
    { userId: user.id },
  )
  const { where } = query.setFindOptions.mock.calls[0][0]
  expect(where).toEqual([
    { admin: user },
    { share: { user, confirmed: true, role: 'admin' } },
    {
      organisation: {
        members: {
          user,
          confirmed: true,
          role: expect.objectContaining({
            type: 'in',
            value: ['owner', 'admin'],
          }),
        },
      },
    },
  ])
})
