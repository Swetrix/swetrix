import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import type { Response } from 'express'
import { ProjectController as CloudController } from '../apps/cloud/src/project/project.controller'
import { ProjectController as CommunityController } from '../apps/community/src/project/project.controller'
import { ProjectService as CloudProjects } from '../apps/cloud/src/project/project.service'
import { ProjectService as CommunityProjects } from '../apps/community/src/project/project.service'
import { redis } from '../apps/community/src/common/constants'
import { clickhouse } from '../apps/community/src/common/integrations/clickhouse'
import { SessionReplayS3Service as CloudStorage } from '../apps/cloud/src/analytics/session-replay-s3.service'
import { SessionReplayS3Service as CommunityStorage } from '../apps/community/src/analytics/session-replay-s3.service'
import { PlanCode, PlanType } from '../apps/cloud/src/user/entities/user.entity'

jest.mock('../apps/cloud/src/analytics/analytics.service', () => ({}))
jest.mock('../apps/community/src/analytics/analytics.service', () => ({}))
jest.mock('../apps/cloud/src/project/gsc.service', () => ({
  parseBrandKeywords: () => [],
}))
jest.mock('../apps/cloud/src/project/idempotent-create.service', () => ({}))
jest.mock('../apps/community/src/project/create-idempotency', () => ({}))
jest.mock('../apps/cloud/src/user/user.service', () => ({}))
jest.mock('../apps/community/src/user/user.service', () => ({}))
jest.mock('../apps/cloud/src/mailer/mailer.service', () => ({}))
jest.mock('../apps/community/src/mailer/mailer.service', () => ({}))
jest.mock('../apps/cloud/src/organisation/organisation.service', () => ({}))
jest.mock(
  '../apps/cloud/src/pending-invitation/pending-invitation.service',
  () => ({}),
)
jest.mock('../apps/cloud/src/common/integrations/clickhouse', () => ({}))
jest.mock('../apps/community/src/common/integrations/clickhouse', () => ({
  clickhouse: { query: jest.fn(), command: jest.fn() },
}))
jest.mock(
  'ioredis',
  () =>
    class {
      on() {}
      del() {}
      get = jest.fn()
      set = jest.fn()
      eval = jest.fn()
    },
)

const pid = 'test12345abc'
const session = { user: {} }
const requested = {
  pageviews: false,
  outboundLinks: true,
  errors: false,
  sessionReplay: true,
}

describe('public tracker config', () => {
  const projects = Object.assign(Object.create(CloudProjects.prototype), {
    findOne: jest.fn(),
  })
  const replayStorage = { isConfigured: jest.fn(() => true) }
  const cloud = Object.assign(Object.create(CloudController.prototype), {
    projectService: projects,
    replayStorage,
  }) as CloudController
  const community = Object.assign(
    Object.create(CommunityController.prototype),
    { replayStorage },
  ) as CommunityController
  const query = jest.mocked(clickhouse.query)

  beforeEach(() => jest.clearAllMocks())

  it.each(['short', 'abcdefghijkl\n', 'abcd--efghij', 'bad/path!123'])(
    'rejects invalid PID %j before touching storage',
    async (id) => {
      await expect(cloud.getTrackerConfig(id)).rejects.toThrow(
        NotFoundException,
      )
      await expect(community.getTrackerConfig(id)).rejects.toThrow(
        NotFoundException,
      )
      expect(projects.findOne).not.toHaveBeenCalled()
      expect(query).not.toHaveBeenCalled()
    },
  )

  it('queries only active, unarchived Cloud projects and returns 404 for a miss', async () => {
    projects.findOne.mockResolvedValue(null)
    await expect(cloud.getTrackerConfig(pid)).rejects.toThrow(NotFoundException)
    expect(projects.findOne).toHaveBeenCalledWith({
      where: { id: pid, active: true, isArchived: false },
      select: {
        id: true,
        trackingSettings: true,
        admin: { id: true, planType: true, planCode: true },
      },
      relations: { admin: true },
    })
  })

  it.each([
    [PlanType.plus, true],
    [PlanType.standard, false],
  ])(
    'applies the current Cloud owner plan %s without exposing it',
    async (planType, sessionReplay) => {
      projects.findOne.mockResolvedValue({
        admin: { planCode: PlanCode['50k'], planType },
        trackingSettings: requested,
      })
      await expect(cloud.getTrackerConfig(pid)).resolves.toEqual({
        ...requested,
        sessionReplay,
      })
    },
  )

  it('ignores inactive CE projects and selects only their script settings', async () => {
    query.mockResolvedValueOnce({
      json: async () => ({ data: [] }),
    } as never)
    query.mockResolvedValue({ json: async () => ({ data: [] }) } as never)
    await expect(community.getTrackerConfig(pid)).rejects.toThrow(
      NotFoundException,
    )
    expect(query).toHaveBeenCalledWith({
      query: expect.stringContaining(
        'SELECT trackingSettings FROM project WHERE id = {id:FixedString(12)} AND active = 1',
      ),
      query_params: { id: pid },
      clickhouse_settings: { use_query_cache: 0 },
    })
  })

  it('holds back a CE configuration while a tracking mutation is pending', async () => {
    query.mockResolvedValueOnce({
      json: async () => ({ data: [{}] }),
    } as never)
    await expect(community.getTrackerConfig(pid)).rejects.toThrow(
      ServiceUnavailableException,
    )
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('keeps recording disabled for CE with unavailable storage', async () => {
    replayStorage.isConfigured.mockReturnValueOnce(false)
    query.mockResolvedValueOnce({
      json: async () => ({ data: [] }),
    } as never)
    query.mockResolvedValue({
      json: async () => ({
        data: [{ trackingSettings: JSON.stringify(requested) }],
      }),
    } as never)
    await expect(community.getTrackerConfig(pid)).resolves.toEqual({
      ...requested,
      sessionReplay: false,
    })
  })
})

describe('Community tracking updates', () => {
  const replayStorage = { isConfigured: jest.fn(() => false) }
  const controller = Object.assign(
    Object.create(CommunityController.prototype),
    {
      projectService: {
        getFullProject: async () => ({
          id: pid,
          adminId: 'owner',
          active: 1,
          passwordHash: 'private',
          trackingSettings: JSON.stringify(requested),
        }),
        validateProject: jest.fn(),
        allowedToManage: jest.fn(),
        formatToClickhouse: CommunityProjects.prototype.formatToClickhouse,
      },
      replayStorage,
      logger: { log: jest.fn() },
    },
  ) as CommunityController
  const command = jest.mocked(clickhouse.command)
  const patch = { trackingSettings: { pageviews: false } }
  const response = { status: jest.fn() } as unknown as Response
  beforeEach(() => jest.clearAllMocks())

  it('normalises saved preferences only for owners and confirmed admins in the project list', async () => {
    const projects = Object.assign(Object.create(CommunityProjects.prototype), {
      getPIDsWhereAnalyticsDataExists: async () => [],
      getPIDsWhereErrorsDataExists: async () => [],
    })
    const list = Object.assign(Object.create(CommunityController.prototype), {
      projectService: projects,
      logger: { log: jest.fn() },
    }) as CommunityController
    const shared = {
      projectTrackingSettings: JSON.stringify(requested),
      confirmed: 1,
      role: 'admin',
    }
    for (const rows of [
      [
        {
          id: pid,
          adminId: 'owner',
          trackingSettings: JSON.stringify(requested),
        },
      ],
      [
        { ...shared, projectId: 'managed' },
        { ...shared, projectId: 'pending', confirmed: 0 },
        { ...shared, projectId: 'readonly', role: 'viewer' },
      ],
      [],
    ]) {
      jest.mocked(clickhouse.query).mockResolvedValueOnce({
        json: async () => ({ data: rows }),
      } as never)
    }
    const page = await list.get({}, 'owner')
    expect(page).toHaveProperty('results')
    if (!('results' in page)) throw new Error('Expected a project list')
    for (const project of page.results) {
      if ([pid, 'managed'].includes(project.id)) {
        expect(project.trackingSettings).toEqual(requested)
      } else {
        expect(project).not.toHaveProperty('trackingSettings')
      }
    }
    expect(page.results).toHaveLength(4)
  })

  it('waits for activation changes without rewriting unrelated columns', async () => {
    await controller.update(pid, { active: false }, 'owner', session, response)
    expect(command).toHaveBeenCalledWith({
      query: expect.stringContaining('UPDATE active={active:Int8} WHERE'),
      query_params: {
        id: pid,
        active: 0,
        trackingMutation: expect.any(String),
      },
      clickhouse_settings: { mutations_sync: '2', wait_end_of_query: 1 },
    })
    await controller.update(
      pid,
      { name: 'New name' },
      'owner',
      session,
      response,
    )
    expect(command).toHaveBeenLastCalledWith({
      query: expect.stringContaining('UPDATE name={name:String} WHERE'),
      query_params: { id: pid, name: 'New name' },
      clickhouse_settings: undefined,
    })
  })

  it('allows opting out of an existing replay preference while storage is unavailable', async () => {
    const save = (sessionReplay: boolean) =>
      controller.update(
        pid,
        { trackingSettings: { sessionReplay } },
        'owner',
        session,
        response,
      )
    await expect(save(true)).rejects.toThrow(ForbiddenException)
    expect(command).not.toHaveBeenCalled()
    await expect(
      controller.update(pid, patch, 'owner', session, response),
    ).resolves.toMatchObject({
      canTrackSessionReplay: false,
      sessionReplayRequested: true,
      trackingSettings: { ...requested, sessionReplay: false },
    })
    const result = await save(false)
    expect(result.trackingSettings).toEqual({
      ...requested,
      sessionReplay: false,
    })
    expect(result).not.toHaveProperty('sessionReplayRequested')
    expect(result).not.toHaveProperty('passwordHash')
  })

  it('reports a timeout as unconfirmed', async () => {
    command.mockRejectedValueOnce(new Error('Timeout error.'))
    await expect(
      controller.update(pid, patch, 'owner', session, response),
    ).resolves.toEqual({ status: 'unconfirmed' })
    expect(response.status).toHaveBeenCalledWith(202)
  })

  it('propagates a rejected mutation', async () => {
    command.mockRejectedValueOnce(new Error('Unknown column'))
    await expect(
      controller.update(pid, patch, 'owner', session, response),
    ).rejects.toThrow('Unknown column')
  })

  it('bypasses the Redis project cache for an unfinished mixed write', async () => {
    command.mockRejectedValueOnce(
      Object.assign(new Error('Mutation is still running'), { code: '341' }),
    )
    await expect(
      controller.update(
        pid,
        { ...patch, active: false },
        'owner',
        session,
        response,
      ),
    ).resolves.toEqual({ status: 'unconfirmed' })
    const [[key, marker]] = jest.mocked(redis.set).mock.calls
    expect(response.status).toHaveBeenCalledWith(202)
    jest.mocked(redis.set).mockClear()
    jest.mocked(redis.get).mockResolvedValueOnce(String(marker))
    const projects = Object.assign(Object.create(CommunityProjects.prototype), {
      getFullProject: async () => ({ id: pid, active: 0 }),
    })
    jest.mocked(clickhouse.query).mockResolvedValueOnce({
      json: async () => ({ data: [{}] }),
    } as never)
    await expect(projects.getRedisProject(pid)).resolves.toMatchObject({
      active: false,
    })
    expect(redis.get).toHaveBeenCalledWith(key)
    expect(redis.set).not.toHaveBeenCalled()
    expect(redis.eval).not.toHaveBeenCalled()

    jest.mocked(redis.get).mockResolvedValueOnce(String(marker))
    jest.mocked(clickhouse.query).mockResolvedValueOnce({
      json: async () => ({ data: [] }),
    } as never)
    const updated = await projects.getRedisProject(pid)
    expect(redis.eval).toHaveBeenCalledWith(
      expect.stringContaining('redis.call("get", KEYS[1]) == ARGV[1]'),
      1,
      key,
      marker,
      JSON.stringify(updated),
      3600,
    )
    expect(redis.set).not.toHaveBeenCalled()
  })

  it('distinguishes newer pending writes to the same project', async () => {
    for (const active of [false, true]) {
      command.mockRejectedValueOnce(new Error('Timeout error.'))
      await controller.update(pid, { active }, 'owner', session, response)
    }
    const [[key, first], [secondKey, second]] = jest.mocked(redis.set).mock
      .calls
    expect(key).toBe(secondKey)
    expect(first).not.toBe(second)
  })
})

describe.each([CloudStorage, CommunityStorage])(
  'session replay storage',
  (Storage) => {
    it.each([
      ['https://host with spaces', false],
      ['ftp://storage.example', false],
      ['storage.example', true],
      ['http://storage.example/', true],
      ['https://storage.example', true],
    ] as const)('checks replay endpoint %s', (endpoint, configured) => {
      const env = jest.replaceProperty(process, 'env', {
        ...process.env,
        SESSION_REPLAY_S3_ENDPOINT: endpoint,
        SESSION_REPLAY_S3_ACCESS_KEY_ID: 'key',
        SESSION_REPLAY_S3_SECRET_ACCESS_KEY: 'secret',
        SESSION_REPLAY_S3_BUCKET: 'bucket',
        SESSION_REPLAY_S3_REGION: '',
      })
      try {
        expect(new Storage().isConfigured()).toBe(configured)
      } finally {
        env.restore()
      }
    })
  },
)

describe('Cloud project tracking settings', () => {
  const owner = {
    id: 'owner',
    planCode: PlanCode['50k'],
    planType: PlanType.standard,
  }
  const project = {
    id: pid,
    admin: owner,
    public: true,
    trackingSettings: requested,
    share: [
      { user: { id: 'admin' }, role: 'admin', confirmed: true },
      { user: { id: 'invitee' }, role: 'admin', confirmed: false },
      { user: { id: 'viewer' }, role: 'viewer', confirmed: true },
      { user: { id: 'org-admin' }, role: 'viewer', confirmed: true },
      { user: { id: 'org-owner' }, role: 'admin', confirmed: false },
    ],
    organisation: {
      members: [
        { user: { id: 'org-owner' }, role: 'owner', confirmed: true },
        { user: { id: 'org-admin' }, role: 'admin', confirmed: true },
        { user: { id: 'org-invitee' }, role: 'admin', confirmed: false },
      ],
    },
  }
  const projects = Object.assign(Object.create(CloudProjects.prototype), {
    getFullProject: async () => project,
    getPinnedProjectIds: async () => [],
    getPIDsWhereAnalyticsDataExists: async () => [],
    getPIDsWhereErrorsDataExists: async () => [],
    getPIDsWhereCaptchaDataExists: async () => [],
    getPIDsWhereSessionReplayDataExists: async () => [],
    update: jest.fn(),
  })
  const controller = Object.assign(Object.create(CloudController.prototype), {
    projectService: projects,
    replayStorage: { isConfigured: () => true },
    logger: { log: jest.fn() },
  }) as CloudController

  beforeEach(() => jest.clearAllMocks())

  it.each([
    ['owner', true],
    ['admin', true],
    ['org-owner', true],
    ['org-admin', true],
    ['invitee', false],
    ['viewer', false],
    ['org-invitee', false],
    ['stranger', false],
  ] as const)(
    'exposes settings to %s only with confirmed management access',
    async (userId, allowed) => {
      const list = await projects.processDefaultResults(
        { results: [project] },
        userId,
      )
      const detail = await controller.getOne(pid, userId, {})
      if (allowed) {
        expect(list.results[0].trackingSettings).toEqual(requested)
        expect(detail).toMatchObject({
          canTrackSessionReplay: false,
          sessionReplayRequested: true,
          trackingSettings: { ...requested, sessionReplay: false },
        })
      } else {
        expect(list.results[0]).not.toHaveProperty('trackingSettings')
        expect(detail).not.toHaveProperty('trackingSettings')
        expect(detail).not.toHaveProperty('sessionReplayRequested')
      }
    },
  )

  it('allows opt-out after a downgrade without overwriting unrelated project fields', async () => {
    await expect(
      controller.update(
        pid,
        { trackingSettings: { sessionReplay: true } },
        'owner',
        session,
      ),
    ).rejects.toThrow(ForbiddenException)
    expect(projects.update).not.toHaveBeenCalled()
    const result = await controller.update(
      pid,
      {
        name: 'New name',
        origins: ['example.org'],
        trackingSettings: { sessionReplay: false },
      },
      'owner',
      session,
    )
    expect(projects.update).toHaveBeenCalledWith(
      { id: pid },
      { name: 'New name', origins: ['example.org'] },
      { sessionReplay: false },
    )
    expect(result.trackingSettings).toEqual({
      ...requested,
      sessionReplay: false,
    })
    expect(result).not.toHaveProperty('sessionReplayRequested')
  })

  it('keeps the owner condition when saving retention with a tracking patch', async () => {
    const settings = {
      analyticsRetentionDays: 7,
      trackingSettings: { errors: true },
    }
    projects.update.mockResolvedValueOnce({ affected: 1 })
    const result = await controller.update(pid, settings, 'owner', session)
    expect(projects.update).toHaveBeenLastCalledWith(
      { id: pid, admin: { id: 'owner' } },
      { analyticsRetentionDays: 7 },
      settings.trackingSettings,
    )
    expect(result).toMatchObject(settings)
  })
})
