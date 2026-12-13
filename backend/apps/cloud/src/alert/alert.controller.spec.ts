import { AlertController } from './alert.controller'
import { QueryMetric } from './dto/alert.dto'

jest.mock('../common/constants', () => ({}))
jest.mock('../common/utils', () => ({ getIPFromHeaders: jest.fn() }))
jest.mock('../common/analytics', () => ({ trackCustom: jest.fn() }))
jest.mock('../project/project.service', () => ({}))
jest.mock('../user/user.service', () => ({}))
jest.mock('../notification-channel/notification-channel.service', () => ({}))
jest.mock('../auth/decorators', () => ({ Auth: () => () => {} }))

it('exposes only channel IDs and the project ID in every alert response', async () => {
  const project = {
    id: 'project',
    admin: { id: 'owner', planCode: 'paid' },
    passwordHash: 'private',
  }
  const channels = [
    {
      id: 'webhook',
      type: 'webhook',
      config: { url: 'https://example.org/hook', secret: 'private' },
      verificationToken: 'private',
    },
    { id: 'push', type: 'webpush', config: { keys: { auth: 'private' } } },
  ]
  const alert = { id: 'alert', project, channels }
  const controller: AlertController = Object.assign(
    Object.create(AlertController.prototype),
    {
      logger: { log: jest.fn(), error: jest.fn() },
      projectService: {
        getFullProject: async () => project,
        allowedToView: jest.fn(),
        allowedToManage: jest.fn(),
        getProjectIdsByAdminId: async () => [project.id],
      },
      alertService: {
        findOne: jest.fn().mockResolvedValue(alert),
        findOneWithRelations: async () => alert,
        paginate: async () => ({ results: [alert], total: 1 }),
        count: async () => 0,
        create: async () => alert,
        update: jest.fn(),
      },
      userService: { findOne: async () => ({ isActive: true }) },
      channelService: { validateChannelsForProject: async () => channels },
    },
  )
  const expected = {
    id: alert.id,
    pid: project.id,
    channels: [{ id: 'webhook' }, { id: 'push' }],
  }

  expect(await controller.getAlert('viewer', alert.id)).toEqual(expected)
  expect(await controller.getProjectAlerts('viewer', project.id)).toEqual({
    results: [expected],
    total: 1,
  })
  expect(
    await controller.createAlert(
      {
        name: 'Traffic',
        pid: project.id,
        queryMetric: QueryMetric.PAGE_VIEWS,
        queryCondition: null,
        queryValue: null,
        queryTime: null,
        channelIds: ['webhook', 'push'],
      },
      'owner',
      {},
      '',
    ),
  ).toEqual(expected)
  expect(
    await controller.updateAlert(alert.id, { active: true }, 'owner'),
  ).toEqual(expected)
})
