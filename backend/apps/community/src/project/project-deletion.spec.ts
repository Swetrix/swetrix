import { redis } from '../common/constants'
import { clickhouse } from '../common/integrations/clickhouse'
import { UserController } from '../user/user.controller'
import { ProjectController } from './project.controller'
import { ProjectService } from './project.service'

jest.mock('../common/constants', () => ({
  isValidPID: () => true,
  getRedisProjectKey: (id: string) => id,
  redis: { del: jest.fn() },
}))
jest.mock('../common/integrations/clickhouse', () => ({
  clickhouse: { command: jest.fn(), query: jest.fn() },
}))
jest.mock('../analytics/analytics.service', () => ({}))
jest.mock('../auth/auth.service', () => ({}))
jest.mock('../mailer/mailer.service', () => ({}))

const pid = 'abcdefghijkl'
const logger = { log: jest.fn(), error: jest.fn() } as any
const command = jest.mocked(clickhouse.command)
const tables = () =>
  command.mock.calls.map(([{ query }]) => query.match(/ALTER TABLE (\w+)/)?.[1])

function expectProjectCleanup() {
  const deleted = tables()
  const project = deleted.indexOf('project')
  expect(project).toBeGreaterThan(0)
  expect(deleted.slice(0, project)).toEqual(
    expect.arrayContaining([
      'events',
      'bot_blocks',
      'error_statuses',
      'profile_aliases',
      'profile_traits',
      'project_dashboard',
    ]),
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  command.mockImplementation(async ({ query }) => {
    if (query.includes('bot_blocks')) throw new Error('bot cleanup failed')
    return {} as any
  })
})

it('keeps the project and shares available for a retry when bot cleanup fails', async () => {
  const controller = new ProjectController(
    { getOwnProject: async () => ({ id: pid }), allowedToManage() {} } as any,
    { deleteData: jest.fn() } as any,
    logger,
    null,
    null,
  )

  await expect(controller.delete(pid, 'owner')).rejects.toThrow(
    'bot cleanup failed',
  )
  expect(tables()).not.toContain('project')
  expect(tables()).not.toContain('project_share')
  expect(redis.del).toHaveBeenCalledWith(pid)

  command.mockReset()
  await controller.delete(pid, 'owner')
  expectProjectCleanup()
  expect(tables().slice(-2)).toEqual(['project_share', 'project'])
  expect(redis.del).toHaveBeenCalledTimes(2)
})

it('keeps owned project IDs on account cleanup failure and evicts each cached project', async () => {
  const projects = [{ id: pid }, { id: 'mnopqrstuvwx' }]
  jest.mocked(clickhouse.query).mockResolvedValue({
    json: async () => ({ data: projects }),
  } as any)
  const deleteUser = jest.fn()
  const controller = new UserController(
    null,
    logger,
    { findOne: async () => ({ id: 'owner' }), delete: deleteUser } as any,
    null,
    { comparePassword: async () => true } as any,
    new ProjectService(),
  )
  const deleteAccount = () =>
    controller.deleteSelf('owner', { password: 'test' })

  await expect(deleteAccount()).rejects.toThrow('accountDeleteError')
  expect(tables()).not.toContain('project')
  expect(deleteUser).not.toHaveBeenCalled()
  for (const { id } of projects) expect(redis.del).toHaveBeenCalledWith(id)

  command.mockReset()
  await deleteAccount()
  expectProjectCleanup()
  expect(deleteUser).toHaveBeenCalledWith('owner')
})
