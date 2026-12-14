import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'

import { ProjectDashboardController as Cloud } from '../apps/cloud/src/project/project-dashboard.controller'
import { ProjectDashboardRepository as CloudRepository } from '../apps/cloud/src/project/project-dashboard.repository'
import { ProjectService as CloudProjects } from '../apps/cloud/src/project/project.service'
import { ProjectDashboardController as Community } from '../apps/community/src/project/project-dashboard.controller'
import { ProjectDashboardRepository as CommunityRepository } from '../apps/community/src/project/project-dashboard.repository'
import { ProjectService as CommunityProjects } from '../apps/community/src/project/project.service'
import { clickhouse } from '../apps/community/src/common/integrations/clickhouse'

jest.mock('ioredis', () => jest.fn())
jest.mock('../apps/cloud/src/common/integrations/clickhouse', () => ({}))
jest.mock('../apps/community/src/common/integrations/clickhouse', () => ({
  clickhouse: { insert: jest.fn(), command: jest.fn(), query: jest.fn() },
}))
jest.mock('../apps/cloud/src/common/utils', () => ({ deriveKey: jest.fn() }))
jest.mock('../apps/community/src/common/utils', () => ({
  deriveKey: jest.fn(),
}))
jest.mock('../apps/cloud/src/user/user.service', () => ({}))
jest.mock('../apps/cloud/src/mailer/mailer.service', () => ({}))
jest.mock('../apps/cloud/src/common/analytics', () => ({}))
jest.mock('../apps/cloud/src/analytics/analytics.service', () => ({}))
jest.mock('../apps/community/src/analytics/analytics.service', () => ({}))

const projectId = 'abcdefghijkl'
const dashboardId = randomUUID()
const params = { projectId, dashboardId }
const card = {
  id: randomUUID(),
  title: 'New visitors',
  x: 0,
  y: 0,
  w: 6,
  h: 3,
  chart: 'line',
  metric: 'visitors',
  filters: [{ dimension: 'country', operator: 'is', value: 'GB' }],
}
const second = { ...card, id: randomUUID(), x: 6 }
const body = { name: 'Weekly report', widgets: [card, second] }

beforeEach(() => jest.clearAllMocks())

describe.each([
  { edition: 'Cloud', Controller: Cloud, Projects: CloudProjects },
  { edition: 'Community', Controller: Community, Projects: CommunityProjects },
])('$edition dashboards', ({ edition, Controller, Projects }) => {
  const project = {
    id: projectId,
    adminId: 'owner',
    admin: { id: 'owner' },
    public: true,
    share: [
      { user: { id: 'manager' }, role: 'admin', confirmed: true },
      { user: { id: 'viewer' }, role: 'viewer', confirmed: true },
      { user: { id: 'pending' }, role: 'admin', confirmed: false },
    ],
    organisation: {
      name: 'Team',
      requireTwoFactorAuthentication: true,
      members: [
        {
          user: { id: 'org', isTwoFactorAuthenticationEnabled: true },
          confirmed: true,
          role: 'admin',
        },
        {
          user: { id: 'locked', isTwoFactorAuthenticationEnabled: false },
          confirmed: true,
          role: 'admin',
        },
      ],
    },
  }
  const projects = Object.assign(Object.create(Projects.prototype), {
    getFullProject: jest.fn().mockResolvedValue(project),
  })
  const store = {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  }
  const controller = new Controller(projects, store as never)

  it('saves complete dashboards and only returns their public fields', async () => {
    const response = await controller.create(params, 'owner', {
      ...body,
      name: ' Weekly report ',
    })
    expect(response).toEqual({ id: expect.any(String), ...body })
    expect(store.create).toHaveBeenCalledWith(projectId, response)
    const changed = { name: 'Updated', widgets: [] }
    await expect(
      controller.update(params, 'manager', changed),
    ).resolves.toEqual({ id: dashboardId, ...changed })
    expect(store.update).toHaveBeenCalledWith(projectId, dashboardId, changed)
    await controller.delete(params, 'owner')
    expect(store.delete).toHaveBeenCalledWith(projectId, dashboardId)
  })

  it('accepts custom metrics, event breakdowns and notes', async () => {
    const widgets = [
      {
        chart: 'stat',
        metric: 'ratio',
        numerator: 'event_count',
        event: 'signup',
        denominator: 'visitors',
        percent: true,
      },
      {
        chart: 'stat',
        metric: 'event_avg',
        event: 'checkout',
        property: 'total',
      },
      { chart: 'list', metric: 'event_count', dimension: 'event' },
      { chart: 'text', metric: 'text', text: 'Count completed checkouts.' },
    ].map((fields, index) => ({
      ...card,
      id: randomUUID(),
      y: index * card.h,
      ...fields,
    }))
    await expect(
      controller.create(params, 'manager', { ...body, widgets }),
    ).resolves.toMatchObject({ widgets })
  })

  it('allows confirmed members to read but excludes public and unconfirmed access', async () => {
    for (const user of [null, 'unrelated', 'pending']) {
      await expect(controller.list(params, user)).rejects.toThrow(
        ForbiddenException,
      )
    }
    expect(store.list).not.toHaveBeenCalled()
    await controller.list(params, 'viewer')
    expect(store.list).toHaveBeenCalledWith(projectId)
    await expect(controller.create(params, 'viewer', body)).rejects.toThrow(
      ForbiddenException,
    )
    await expect(controller.update(params, 'pending', body)).rejects.toThrow(
      ForbiddenException,
    )
    await expect(controller.delete(params, 'viewer')).rejects.toThrow(
      ForbiddenException,
    )
    expect(store.create).not.toHaveBeenCalled()
    expect(store.update).not.toHaveBeenCalled()
    expect(store.delete).not.toHaveBeenCalled()
  })

  if (edition === 'Cloud') {
    it('respects confirmed organisation membership and two-factor enforcement', async () => {
      await controller.list(params, 'org')
      await controller.create(params, 'org', body)
      await expect(controller.list(params, 'locked')).rejects.toMatchObject({
        response: { code: 'ORGANISATION_2FA_REQUIRED' },
      })
      await expect(controller.delete(params, 'locked')).rejects.toThrow(
        ForbiddenException,
      )
    })
  }

  it('rejects malformed, overlapping and oversized configurations before writing', async () => {
    for (const invalid of [
      { ...body, name: ' ' },
      { ...body, projectId: 'unexpected' },
      {
        widgets: Array.from({ length: 21 }, (_, i) => ({
          ...card,
          id: randomUUID(),
          y: i * 4,
        })),
      },
      { widgets: [card, { ...second, id: card.id }] },
      { widgets: [card, { ...second, x: 5 }] },
      ...[
        { x: 7 },
        { w: 2 },
        { h: 11 },
        { y: 201 },
        { x: 0.5 },
        { id: 'not-a-uuid' },
        { title: ' ' },
        { metric: 'unsupported' },
        { metric: 'event_count' },
        { metric: 'event_sum', event: 'checkout' },
        { metric: 'ratio', numerator: 'visitors', denominator: 'event_count' },
        { chart: 'text', metric: 'text', text: ' ' },
        { chart: 'unknown' },
        { chart: 'donut' },
        { chart: 'stat', metric: 'ttfb' },
        { chart: 'list', metric: 'session_duration', dimension: 'country' },
        { chart: 'bar', metric: 'users', dimension: 'entry_page' },
        { chart: 'table', metric: 'load_time', dimension: 'utm_source' },
        {
          chart: 'line',
          metric: 'event_sum',
          event: 'checkout',
          property: 'total',
        },
        { limit: 51 },
        { text: 'x'.repeat(2001) },
        { filters: Array(11).fill(card.filters[0]) },
        { filters: [{ ...card.filters[0], value: 3 }] },
        { dimension: 'invalid' },
        { query: 'unsupported' },
      ].map((patch) => ({ widgets: [{ ...card, ...patch }] })),
    ]) {
      await expect(
        controller.create(params, 'manager', { ...body, ...invalid }),
      ).rejects.toThrow(BadRequestException)
    }
    expect(store.create).not.toHaveBeenCalled()
  })

  it('requires scoped project keys on every route', () => {
    for (const method of ['list', 'create', 'update', 'delete'] as const) {
      expect(
        Reflect.getMetadata('apiKeyAccess', controller[method]),
      ).toMatchObject({
        field: 'projectId',
        source: 'params',
        scope: method === 'list' ? 'projects:read' : 'projects:write',
      })
    }
  })
})

it('scopes Cloud updates and deletions by project and reports missing dashboards', async () => {
  const mysql = {
    update: jest.fn().mockResolvedValue({ affected: 0 }),
    delete: jest.fn().mockResolvedValue({ affected: 0 }),
  }
  const repository = new CloudRepository(mysql as never)
  const changed = { name: 'Updated', widgets: [] }
  await expect(
    repository.update(projectId, dashboardId, changed),
  ).rejects.toThrow(NotFoundException)
  await expect(repository.delete(projectId, dashboardId)).rejects.toThrow(
    NotFoundException,
  )
  expect(mysql.update).toHaveBeenCalledWith(
    { projectId, id: dashboardId },
    changed,
  )
  expect(mysql.delete).toHaveBeenCalledWith({ projectId, id: dashboardId })
})

it('persists Community cards as JSON and synchronizes project-scoped mutations', async () => {
  const repository = new CommunityRepository()
  const dashboard = { id: dashboardId, name: 'Example', widgets: [] }
  const stored = { ...dashboard, widgets: '[]' }
  const query = jest.mocked(clickhouse.query)
  query.mockResolvedValueOnce({ json: async () => [stored] } as never)
  await repository.create(projectId, dashboard)
  expect(clickhouse.insert).toHaveBeenCalledWith(
    expect.objectContaining({ values: [{ projectId, ...stored }] }),
  )
  await expect(repository.list(projectId)).resolves.toEqual([dashboard])

  query.mockResolvedValueOnce({ json: async () => [] } as never)
  await expect(repository.delete(projectId, dashboardId)).rejects.toThrow(
    NotFoundException,
  )
  expect(clickhouse.command).not.toHaveBeenCalled()
  query.mockResolvedValue({ json: async () => [{}] } as never)
  await repository.update(projectId, dashboardId, dashboard)
  await repository.delete(projectId, dashboardId)
  expect(clickhouse.command).toHaveBeenCalledTimes(2)
  for (const [operation] of jest.mocked(clickhouse.command).mock.calls) {
    expect(operation.query).toContain(
      'WHERE projectId = {projectId:FixedString(12)} AND id = {id:UUID}',
    )
    expect(operation.query_params).toMatchObject({ projectId, id: dashboardId })
    expect(operation.clickhouse_settings).toEqual({ mutations_sync: '2' })
  }
})
