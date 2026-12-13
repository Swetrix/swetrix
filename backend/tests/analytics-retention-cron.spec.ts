import { Between, MoreThan } from 'typeorm'

const mockClickhouse = { command: jest.fn(), query: jest.fn() }
jest.mock('../apps/cloud/src/common/integrations/clickhouse', () => ({
  retentionClickhouse: mockClickhouse,
}))
jest.mock('../apps/community/src/common/integrations/clickhouse', () => ({
  retentionClickhouse: mockClickhouse,
}))
jest.mock('../apps/cloud/src/common/constants', () => ({}))
jest.mock('../apps/cloud/src/common/utils', () => ({}))
jest.mock('../apps/cloud/src/analytics/analytics.service', () => ({}))
jest.mock('../apps/cloud/src/analytics/salt.service', () => ({}))
jest.mock('../apps/cloud/src/project/project.service', () => ({}))
jest.mock('../apps/cloud/src/user/user.service', () => ({}))
jest.mock('../apps/community/src/analytics/analytics.service', () => ({}))
jest.mock('../apps/community/src/analytics/salt.service', () => ({}))

import { TaskManagerService as Cloud } from '../apps/cloud/src/task-manager/task-manager.service'
import { TaskManagerService as Community } from '../apps/community/src/task-manager/task-manager.service'
import { RETENTION_BATCH_SIZE as cloudBatch } from '../apps/cloud/src/task-manager/analytics-retention'
import { RETENTION_BATCH_SIZE as communityBatch } from '../apps/community/src/task-manager/analytics-retention'

describe.each([
  { edition: 'Cloud', service: Cloud, batch: cloudBatch },
  { edition: 'Community', service: Community, batch: communityBatch },
])('$edition daily retention', ({ service, batch }) => {
  const find = jest.fn()
  const refreshUsageAfterDeletion = jest.fn()
  const logger = { error: jest.fn() }
  const run = () =>
    service.prototype.cleanupExpiredAnalytics.call({
      projectService: { find, refreshUsageAfterDeletion },
      logger,
    })

  const page = (data: { id: string; analyticsRetentionDays: number }[]) => {
    if (service === Cloud) {
      find.mockResolvedValueOnce(data)
    } else {
      mockClickhouse.query.mockResolvedValueOnce({
        json: async () => ({ data }),
      })
    }
  }

  beforeEach(() => jest.resetAllMocks())

  it('runs once daily at 04:00 UTC without overlapping', () => {
    const cleanup = service.prototype.cleanupExpiredAnalytics
    expect(Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', cleanup)).toMatchObject(
      {
        cronTime: '0 4 * * *',
        timeZone: 'UTC',
        waitForCompletion: true,
      },
    )
  })

  it.each([
    { state: 'no projects', rows: [] },
    {
      state: 'retention off',
      rows: [{ id: 'abcdefghijkl', analyticsRetentionDays: 0 }],
    },
  ])('does nothing with $state', async ({ rows }) => {
    page(rows)
    await run()
    expect(mockClickhouse.command).not.toHaveBeenCalled()
    expect(refreshUsageAfterDeletion).not.toHaveBeenCalled()
  })

  it('advances by project ID and isolates failed event deletions from other tables and batches', async () => {
    const first = Array.from({ length: batch }, (_, i) => ({
      id: String(i).padStart(12, '0'),
      analyticsRetentionDays: 30,
    }))
    const last = { id: 'abcdefghijkl', analyticsRetentionDays: 7 }
    page(first)
    page([last])
    const failure = new Error('events unavailable')
    mockClickhouse.command.mockImplementation(
      async ({ query, query_params }) => {
        if (
          query.includes('TABLE events ') &&
          query_params.pids[0] === first[0].id
        ) {
          throw failure
        }
      },
    )
    await run()

    const after = first.at(-1).id
    if (service === Cloud) {
      expect(find).toHaveBeenCalledTimes(2)
      expect(find.mock.calls[1][0]).toMatchObject({
        where: {
          id: MoreThan(after),
          analyticsRetentionDays: Between(1, 3650),
        },
        order: { id: 'ASC' },
        take: batch,
      })
      expect(refreshUsageAfterDeletion.mock.calls).toEqual([[last.id]])
    } else {
      expect(mockClickhouse.query).toHaveBeenCalledTimes(2)
      expect(mockClickhouse.query.mock.calls[1][0].query_params).toMatchObject({
        after,
        maxDays: 3650,
        limit: batch,
      })
      expect(refreshUsageAfterDeletion).not.toHaveBeenCalled()
    }
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('events'),
      failure,
    )
    for (const table of ['events', 'sessions']) {
      const batches = mockClickhouse.command.mock.calls
        .filter(([command]) => command.query.includes(`TABLE ${table} `))
        .map(([command]) => command.query_params.pids)
      expect(batches).toEqual([first.map(({ id }) => id), [last.id]])
    }
  })

  if (service === Cloud) {
    it('refreshes usage only for relevant periods and continues if one refresh fails', async () => {
      const ids = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb']
      page([
        ...ids.map((id) => ({ id, analyticsRetentionDays: 30 })),
        { id: 'cccccccccccc', analyticsRetentionDays: 62 },
      ])
      const failure = new Error('usage unavailable')
      refreshUsageAfterDeletion.mockRejectedValueOnce(failure)
      await run()
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining(ids[0]),
        failure,
      )
      expect(refreshUsageAfterDeletion.mock.calls).toEqual(
        ids.map((id) => [id]),
      )
    })
  }
})
