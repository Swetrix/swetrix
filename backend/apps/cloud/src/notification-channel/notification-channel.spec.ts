import 'reflect-metadata'
import {
  Column,
  DataSource,
  Entity,
  PrimaryColumn,
  QueryResult,
  QueryRunner,
} from 'typeorm'

jest.mock('../user/entities/user.entity', () => ({ User: class User {} }))
jest.mock('../project/entity/project.entity', () => ({
  Project: class Project {},
}))
jest.mock('../organisation/entity/organisation.entity', () => ({
  Organisation: class Organisation {},
}))
jest.mock('../alert/entity/alert.entity', () => ({ Alert: class Alert {} }))
jest.mock('../project/project.service', () => ({ ProjectService: class {} }))
jest.mock('../organisation/organisation.service', () => ({
  OrganisationService: class {},
}))
jest.mock('../common/constants', () => ({
  PID_REGEX: /^[a-zA-Z0-9]{12}$/,
  redis: { set: jest.fn(), getdel: jest.fn() },
}))
jest.mock('../auth/decorators', () => ({ Auth: () => () => {} }))
jest.mock('../integrations/telegram/telegram.service', () => ({
  TelegramService: class {},
}))
jest.mock('../mailer/mailer.service', () => ({ MailerService: class {} }))

import { redis } from '../common/constants'
import { issueTelegramChannelCode } from '../integrations/telegram/telegram-channel-code'
import { ChannelDispatcherService } from './dispatchers/channel-dispatcher.service'
import { TelegramChannelService } from './dispatchers/telegram-channel.service'
import { User } from '../user/entities/user.entity'
import { Project } from '../project/entity/project.entity'
import { Organisation } from '../organisation/entity/organisation.entity'
import { Alert } from '../alert/entity/alert.entity'
import {
  NotificationChannel,
  NotificationChannelType,
} from './entity/notification-channel.entity'
import { NotificationChannelController } from './notification-channel.controller'
import { NotificationChannelService } from './notification-channel.service'

for (const target of [User, Project, Organisation, Alert]) {
  Entity()(target)
  PrimaryColumn('varchar')(target.prototype, 'id')
}
Column('varchar')(User.prototype, 'telegramChatId')
Column('boolean')(User.prototype, 'isTelegramChatIdConfirmed')

describe('notification channel list scope', () => {
  let controller: NotificationChannelController
  let service: NotificationChannelService
  let query: jest.Mock

  beforeEach(async () => {
    const source = new DataSource({
      type: 'mysql',
      database: 'notification_channel_test',
      entities: [NotificationChannel, User, Project, Organisation, Alert],
    })
    await (source as any).buildMetadatas()

    query = jest.fn(async (_sql: string, parameters: string[]) => {
      const ownerId = parameters[0]
      const scope = ownerId.split('-')[0]
      const result = new QueryResult()
      result.records = [
        {
          NotificationChannel_id: `${scope}-channel`,
          NotificationChannel_name: 'Slack alerts',
          NotificationChannel_type: NotificationChannelType.SLACK,
          NotificationChannel_config: JSON.stringify({
            url: 'https://hooks.slack.com/services/T000/B000/secret',
          }),
          NotificationChannel_isVerified: 1,
          NotificationChannel_userId: scope === 'user' ? ownerId : null,
          NotificationChannel_organisationId:
            scope === 'organisation' ? ownerId : null,
          NotificationChannel_projectId: scope === 'project' ? ownerId : null,
        },
      ]
      return result
    })
    jest.spyOn(source, 'createQueryRunner').mockReturnValue({
      query,
      release: jest.fn(),
      broadcaster: { broadcast: jest.fn() },
      isTransactionActive: false,
      isReleased: false,
    } as unknown as QueryRunner)

    const projects = {
      getProjectIdsManageableByUser: jest.fn(async (id) =>
        id === 'user-id' ? ['project-id'] : [],
      ),
      getFullProject: jest.fn(async () => ({
        id: 'project-id',
        admin: { id: 'user-id' },
        organisation: { id: 'organisation-id' },
      })),
      allowedToManage: jest.fn(),
    }
    const organisations = {
      getManagedOrganisationIds: jest.fn(async () => ['organisation-id']),
      canManageOrganisation: jest.fn(async () => true),
    }
    service = new NotificationChannelService(
      source.getRepository(NotificationChannel),
      projects as any,
      organisations as any,
    )
    controller = new NotificationChannelController(
      service,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    )
  })

  const expectedChannel = (scope: string) => ({
    id: `${scope}-channel`,
    scope,
    userId: scope === 'user' ? 'user-id' : null,
    organisationId: scope === 'organisation' ? 'organisation-id' : null,
    projectId: scope === 'project' ? 'project-id' : null,
  })

  it('keeps a persisted Slack channel visible in personal settings after reloading', async () => {
    const channels = await controller.list(
      'user-id',
      undefined,
      undefined,
      'user',
    )

    expect(channels).toHaveLength(1)
    expect(channels[0]).toMatchObject({
      ...expectedChannel('user'),
      type: 'slack',
      isVerified: true,
      config: { url: 'https://hooks.slack.com/services/T000/…' },
    })
  })

  it('preserves ownership for all visible channel scopes', async () => {
    const channels = await controller.list('user-id')

    expect(channels).toHaveLength(3)
    expect(channels).toEqual(
      expect.arrayContaining(
        ['user', 'organisation', 'project'].map((scope) =>
          expect.objectContaining(expectedChannel(scope)),
        ),
      ),
    )
  })

  it('omits project channels from the unfiltered list for viewers', async () => {
    const channels = await controller.list('viewer-id')
    expect(channels.some((channel) => channel.projectId)).toBe(false)
  })

  it('preserves ownership for project and inherited channels', async () => {
    const channels = await controller.list('user-id', 'project-id')

    expect(channels).toHaveLength(3)
    for (const channel of channels) {
      if (channel.scope !== 'project') {
        expect(channel.config).toEqual({ unsubscribed: false })
      }
    }
    expect(channels).toEqual(
      expect.arrayContaining(
        ['user', 'organisation', 'project'].map((scope) =>
          expect.objectContaining(expectedChannel(scope)),
        ),
      ),
    )
  })

  it('limits project settings to channels managed from that project', async () => {
    const channels = await controller.list(
      'user-id',
      'project-id',
      undefined,
      'project',
    )
    expect(channels).toHaveLength(1)
    expect(channels[0]).toMatchObject(expectedChannel('project'))
  })

  it('preserves ownership for organisation settings', async () => {
    const channels = await controller.list(
      'user-id',
      undefined,
      'organisation-id',
    )

    expect(channels).toHaveLength(1)
    expect(channels[0]).toMatchObject(expectedChannel('organisation'))
  })

  it('keeps only legacy destinations matching a confirmed channel owner', async () => {
    const channels = ['linked', 'changed', 'unconfirmed'].map(
      (id) =>
        ({
          id,
          type: NotificationChannelType.TELEGRAM,
          isVerified: true,
          config: { chatId: '123' },
        }) as NotificationChannel,
    )
    const result = new QueryResult()
    result.records = ['linked', 'changed'].map((id) => ({
      NotificationChannel_id: id,
      NotificationChannel__NotificationChannel_user_id: id,
      NotificationChannel__NotificationChannel_user_telegramChatId:
        id === 'linked' ? '123' : '456',
    }))
    query.mockResolvedValueOnce(result)
    await service.refreshTelegramVerification(channels)
    expect(query).toHaveBeenCalledTimes(1)
    expect(query.mock.calls[0][0]).toContain('isTelegramChatIdConfirmed')
    expect(query.mock.calls[0][1]).toContain(true)
    expect(channels.map((channel) => channel.isVerified)).toEqual([
      true,
      false,
      false,
    ])
  })
})

describe('notification channel verification', () => {
  const addMessage = jest.fn()
  const repository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn((row) => row),
    save: jest.fn(async (row) => row),
    count: jest.fn(async () => 0),
    manager: {
      transaction: (run) =>
        run({
          findOne: async () => ({ id: 'owner' }),
          getRepository: () => repository,
        }),
    },
  }
  const service = new NotificationChannelService(
    repository as any,
    { getFullProject: async () => ({}), allowedToManage: jest.fn() } as any,
    { canManageOrganisation: async () => true } as any,
  )
  const dispatcher = new ChannelDispatcherService(
    undefined,
    new TelegramChannelService(service, { addMessage } as any),
    undefined,
    undefined,
    undefined,
    undefined,
  )
  const dto = { name: 'Alerts', type: NotificationChannelType.TELEGRAM }
  const legacy = {
    ...dto,
    id: 'channel',
    user: { id: 'owner' },
    config: { chatId: '123' },
    isVerified: true,
  } as NotificationChannel
  const message = { body: 'Alert', context: {} }

  beforeEach(() => {
    jest.clearAllMocks()
    repository.findOne.mockResolvedValue({ ...legacy })
    repository.find.mockResolvedValue([])
    const codes = new Map<string, string>()
    ;(redis.set as jest.Mock).mockImplementation((key, chatId) =>
      codes.set(key, chatId),
    )
    ;(redis.getdel as jest.Mock).mockImplementation((key) => {
      const chatId = codes.get(key)
      codes.delete(key)
      return chatId ?? null
    })
  })

  it.each([
    [NotificationChannelType.EMAIL, { address: 'alerts@example.org' }],
    [NotificationChannelType.WEBHOOK, { url: 'https://example.org/hook' }],
  ] as const)('keeps %s pending until verified', async (type, config) => {
    const channel = await service.create(
      { name: 'Alerts', type, config },
      'owner',
    )
    expect(channel.isVerified).toBe(false)
    expect(channel.verificationToken).toMatch(/^[a-f0-9]{48}$/)
    expect(redis.getdel).not.toHaveBeenCalled()
  })

  it('still verifies valid Slack webhook URLs on save', async () => {
    const channel = await service.create(
      {
        name: 'Alerts',
        type: NotificationChannelType.SLACK,
        config: { url: 'https://hooks.slack.com/services/example' },
      },
      'owner',
    )
    expect(channel.isVerified).toBe(true)
    expect(channel.verificationToken).toBeNull()
  })

  it.each([
    { userScoped: true },
    { projectId: 'project' },
    { organisationId: 'org' },
  ])(
    'rejects a client-supplied chat ID and verification flag for %j',
    async (scope) => {
      const config = { chatId: '456', verifiedByBot: true }
      await expect(
        service.create({ ...dto, ...scope, config }, 'owner'),
      ).rejects.toThrow('/connect')
      expect(repository.save).not.toHaveBeenCalled()
    },
  )

  it('uses the issuing private chat exactly once and never stores the code', async () => {
    const code = await issueTelegramChannelCode(123)
    expect(redis.set).toHaveBeenCalledWith(expect.any(String), '123', 'EX', 600)
    const input = { ...dto, config: { code, chatId: '456' } }
    const channel = await service.create(input, 'owner')
    expect(channel.config).toEqual({ chatId: '123', verifiedByBot: true })
    await expect(service.create(input, 'owner')).rejects.toThrow('/connect')
    await dispatcher.sendOne(channel, message)
    expect(addMessage).toHaveBeenCalledWith('123', 'Alert', expect.anything())
  })

  it('requires a fresh code to change or reverify a destination', async () => {
    await expect(
      service.update('channel', { config: { chatId: '456' } }, 'owner'),
    ).rejects.toThrow('/connect')
    const renamed = await service.update(
      'channel',
      { name: 'Renamed' },
      'owner',
    )
    expect(renamed.isVerified).toBe(false)
    const code = await issueTelegramChannelCode(456)
    const updated = await service.update(
      'channel',
      { config: { code } },
      'owner',
    )
    expect(updated.isVerified).toBe(true)
    await dispatcher.dispatch([updated], message)
    expect(addMessage).toHaveBeenCalledWith('456', 'Alert', expect.anything())
  })

  it('keeps independently verified chats intact when linking a Telegram account', async () => {
    const personal = {
      ...legacy,
      config: { chatId: '123', verifiedByBot: true },
    }
    repository.find.mockResolvedValue([personal])
    const linked = await service.upsertTelegramChannel('owner', '456')
    expect(linked.config).toEqual({ chatId: '456' })
    expect(personal.config).toEqual({ chatId: '123', verifiedByBot: true })
    repository.find.mockResolvedValue([personal, linked])
    expect(await service.upsertTelegramChannel('owner', '456')).toBe(linked)
    expect(repository.create).toHaveBeenCalledTimes(1)
  })

  it('allows a scheduled send for an exact account link and blocks it after unlinking', async () => {
    repository.find.mockResolvedValueOnce([
      { id: legacy.id, user: { telegramChatId: '123' } },
    ])
    await dispatcher.dispatch([{ ...legacy, user: undefined }], message)
    expect(addMessage).toHaveBeenCalledWith('123', 'Alert', expect.anything())
    await expect(dispatcher.sendOne({ ...legacy }, message)).rejects.toThrow(
      'Verify',
    )
    expect(addMessage).toHaveBeenCalledTimes(1)
  })

  it('blocks unproven stored channels on both test and scheduled sends', async () => {
    await expect(dispatcher.sendOne({ ...legacy }, message)).rejects.toThrow(
      'Verify',
    )
    await dispatcher.dispatch([{ ...legacy, user: undefined }], message)
    await expect(
      dispatcher.sendOne(
        {
          ...legacy,
          isVerified: false,
          config: { chatId: '123', verifiedByBot: true },
        },
        message,
      ),
    ).rejects.toThrow('Verify')
    expect(addMessage).not.toHaveBeenCalled()
  })
})
