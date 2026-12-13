import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common'
import { validateSync } from 'class-validator'
import type { Response } from 'express'
import { redis } from '../common/constants'
import { clickhouse } from '../common/integrations/clickhouse'
import { UserController } from '../user/user.controller'
import { UpdateProjectDto } from './dto'
import { ProjectController } from './project.controller'
import { ProjectService } from './project.service'

jest.mock('../common/constants', () => ({
  isValidPID: () => true,
  getRedisProjectKey: (id: string) => id,
  redis: { del: jest.fn() },
}))
jest.mock('../common/integrations/clickhouse', () => ({
  clickhouse: { command: jest.fn(), query: jest.fn(), insert: jest.fn() },
}))
jest.mock('../analytics/analytics.service', () => ({}))
jest.mock('../auth/auth.service', () => ({}))
jest.mock('../mailer/mailer.service', () => ({}))

const pid = 'abcdefghijkl'
const session = { user: {} }
const response = { status: jest.fn() } as unknown as Response
const logger = { log: jest.fn() } as any
const command = jest.mocked(clickhouse.command)
const query = jest.mocked(clickhouse.query)
const project = {
  id: pid,
  adminId: 'owner',
  analyticsRetentionDays: 90,
  passwordHash: 'hash',
  captchaSecretKey: 'secret',
  share: [
    { id: 'share', role: 'admin', confirmed: true, user: { id: 'admin' } },
  ],
}

function setup() {
  const service = new ProjectService()
  jest.spyOn(service, 'getFullProject').mockResolvedValue({ ...project } as any)
  const users = {
    findOne: jest.fn(async ({ id, email }) => ({
      id: id ?? 'recipient',
      email: email ?? 'owner@example.org',
    })),
  }
  const controller = new ProjectController(
    service,
    { isConfigured: () => false } as any,
    null,
    logger,
    users as any,
    { sendEmail: jest.fn() } as any,
  )
  return { service, controller, users }
}

beforeEach(() => jest.clearAllMocks())

it('reserves transfer, reset and deletion for the project owner', async () => {
  const { controller, users } = setup()
  const transfer = { projectId: pid, email: 'recipient@example.org' }
  await expect(
    controller.transferProject(transfer, 'admin'),
  ).rejects.toBeInstanceOf(ForbiddenException)
  await expect(controller.reset(pid, 'admin')).rejects.toBeInstanceOf(
    ForbiddenException,
  )
  await expect(
    controller.update(
      pid,
      { analyticsRetentionDays: 1 },
      'admin',
      session,
      response,
    ),
  ).rejects.toBeInstanceOf(ForbiddenException)
  await expect(controller.delete(pid, 'admin')).rejects.toBeInstanceOf(
    ForbiddenException,
  )
  expect(users.findOne).not.toHaveBeenCalled()
  expect(command).not.toHaveBeenCalled()

  query.mockResolvedValueOnce({
    json: async () => ({ data: [{ adminId: 'recipient' }] }),
  } as any)
  await controller.transferProject(transfer, 'owner')
  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({
      query: expect.stringContaining('AND adminId = {oldAdminId:String}'),
      query_params: {
        projectId: pid,
        oldAdminId: 'owner',
        userId: 'recipient',
      },
    }),
  )
  expect(redis.del).toHaveBeenCalledWith(pid)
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

it.each([30, 0])(
  'synchronously saves %i retention days for the owner',
  async (days) => {
    const { controller } = setup()
    const settings = { analyticsRetentionDays: days }
    query.mockResolvedValueOnce({
      json: async () => ({ data: [{ ...project, ...settings }] }),
    } as any)
    const result = await controller.update(
      pid,
      settings,
      'owner',
      session,
      response,
    )
    expect(result).toMatchObject(settings)
    const update = command.mock.calls[0][0]
    expect(update.query).toContain(
      'analyticsRetentionDays={analyticsRetentionDays:UInt16}',
    )
    expect(update.query).toContain('AND adminId={ownerId:String}')
    expect(update.query_params).toEqual({
      ...settings,
      id: pid,
      ownerId: 'owner',
    })
    expect(update.clickhouse_settings).toEqual({ mutations_sync: '2' })
    expect(redis.del).toHaveBeenCalledWith(pid)
  },
)

it('guards retention and tracking changes in the same mutation', async () => {
  const { controller } = setup()
  const settings = {
    analyticsRetentionDays: 7,
    trackingSettings: { errors: true },
  }
  query.mockResolvedValueOnce({
    json: async () => ({ data: [{ ...project, ...settings }] }),
  } as any)
  const result = await controller.update(
    pid,
    settings,
    'owner',
    session,
    response,
  )
  expect(result).toMatchObject(settings)
  expect(command).toHaveBeenCalledTimes(1)
  const update = command.mock.calls[0][0]
  expect(update.query).toContain('AND adminId={ownerId:String}')
  expect(update.query).toContain('jsonMergePatch')
  expect(update.query_params).toEqual({
    id: pid,
    ownerId: 'owner',
    analyticsRetentionDays: 7,
    trackingPatch: JSON.stringify(settings.trackingSettings),
    trackingMutation: expect.any(String),
  })
  expect(update.clickhouse_settings).toEqual({
    mutations_sync: '2',
    wait_end_of_query: 1,
  })
})

it('does not acknowledge a retention change after an ownership transfer', async () => {
  const { controller } = setup()
  query.mockResolvedValueOnce({
    json: async () => ({ data: [{ ...project, adminId: 'new-owner' }] }),
  } as any)
  await expect(
    controller.update(
      pid,
      { analyticsRetentionDays: 0 },
      'owner',
      session,
      response,
    ),
  ).rejects.toBeInstanceOf(ConflictException)
})

it('prevents API key writes and excludes retention from unrelated updates', async () => {
  const { controller } = setup()
  await expect(
    controller.update(
      pid,
      { analyticsRetentionDays: 1 },
      'owner',
      {
        user: { apiKeyAccess: { scopes: ['projects:write'] } as any },
      },
      response,
    ),
  ).rejects.toBeInstanceOf(ForbiddenException)
  expect(command).not.toHaveBeenCalled()
  await controller.update(pid, { name: 'Site' }, 'admin', session, response)
  expect(command.mock.calls[0][0].query).not.toContain('analyticsRetentionDays')
})

it('only returns the project ID and collaborators when sharing', async () => {
  const { controller } = setup()
  query.mockResolvedValueOnce({ json: async () => ({ data: [] }) } as any)
  query.mockResolvedValueOnce({
    json: async () => ({
      data: [
        {
          id: 'invitation',
          userId: 'recipient',
          email: 'recipient@example.org',
          role: 'viewer',
          confirmed: 0,
          created: '2026-01-01',
          updated: '2026-01-01',
        },
      ],
    }),
  } as any)
  const response = await controller.share(
    pid,
    { email: 'recipient@example.org', role: 'viewer' },
    'admin',
  )
  expect(response).toEqual({
    id: pid,
    share: [
      {
        id: 'invitation',
        confirmed: false,
        role: 'viewer',
        created: '2026-01-01',
        updated: '2026-01-01',
        user: { id: 'recipient', email: 'recipient@example.org' },
      },
    ],
  })
})

it('rejects invitations to the same account even if email casing differs', async () => {
  const { controller, users } = setup()
  users.findOne.mockResolvedValue({ id: 'owner', email: 'owner@example.org' })
  await expect(
    controller.share(
      pid,
      { email: 'OWNER@example.org', role: 'admin' },
      'owner',
    ),
  ).rejects.toThrow('You cannot share with yourself')
  expect(clickhouse.insert).not.toHaveBeenCalled()
})

it('returns only the project ID on funnel creation', async () => {
  const { controller } = setup()
  const result = await controller.createFunnel(
    { pid, name: 'Buy', steps: ['/', '/buy'] },
    'owner',
  )
  expect(result.project).toEqual({ id: pid })
})

it('keeps project secrets out of public views while a share is pending', async () => {
  const { controller, service } = setup()
  const pending = { ...project.share[0], confirmed: false }
  jest.mocked(service.getFullProject).mockResolvedValueOnce({
    ...project,
    public: true,
    share: [pending],
  } as any)
  query.mockResolvedValue({ json: async () => ({ data: [] }) } as any)
  const result = await controller.getOne(pid, 'admin', {})
  expect(result).not.toHaveProperty('captchaSecretKey')
  expect(result).not.toHaveProperty('share')
})

it('only deletes a share from the project the caller manages', async () => {
  const { controller } = setup()
  await expect(
    controller.deleteShare(pid, 'another-share', 'admin'),
  ).rejects.toBeInstanceOf(NotFoundException)
  await expect(
    controller.deleteShare(pid, 'share', 'outsider'),
  ).rejects.toBeInstanceOf(ForbiddenException)
  expect(command).not.toHaveBeenCalled()
  await controller.deleteShare(pid, 'share', 'admin')
  expect(command).toHaveBeenCalledWith({
    query: expect.stringContaining('AND projectId={projectId:FixedString(12)}'),
    query_params: { id: 'share', projectId: pid },
    clickhouse_settings: { mutations_sync: '2' },
  })
  expect(redis.del).toHaveBeenCalledWith(pid)
})

it('waits for the collaborator to leave before evicting cached access', async () => {
  const { service } = setup()
  const controller = new UserController(null, logger, null, null, null, service)
  query.mockResolvedValueOnce({
    json: async () => ({ data: [{ userId: 'admin', projectId: pid }] }),
  } as any)
  command.mockImplementationOnce(async () => {
    expect(redis.del).not.toHaveBeenCalled()
    return {} as any
  })
  await controller.deleteShare('admin', 'share')
  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({
      query_params: { id: 'share', projectId: pid },
      clickhouse_settings: { mutations_sync: '2' },
    }),
  )
  expect(redis.del).toHaveBeenCalledWith(pid)
})
