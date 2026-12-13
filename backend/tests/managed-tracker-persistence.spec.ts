import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { QueryParams } from '@clickhouse/client'
import { DataSource, EntitySchema } from 'typeorm'
import { Project } from '../apps/cloud/src/project/entity/project.entity'
import { ProjectService } from '../apps/cloud/src/project/project.service'
import {
  getProjectClickhouse,
  updateProjectClickhouse,
} from '../apps/community/src/common/utils'

jest.mock('../apps/cloud/src/user/user.service', () => ({}))
jest.mock('../apps/cloud/src/mailer/mailer.service', () => ({}))
jest.mock('../apps/cloud/src/common/integrations/clickhouse', () => ({}))
jest.mock('../apps/community/src/common/constants', () => ({}))
jest.mock('../apps/community/src/common/integrations/clickhouse', () => ({
  get clickhouse() {
    return mockClickhouse
  },
}))
jest.mock(
  'ioredis',
  () =>
    class {
      on() {}
    },
)

const id = 'test00000001'
const mysqlUrl = process.env.SWETRIX_TRACKER_TEST_MYSQL_URL
const clickhouseLocal = process.env.SWETRIX_TRACKER_TEST_CLICKHOUSE_LOCAL
const mockClickhouse = { command: jest.fn(), query: jest.fn() }

;(mysqlUrl ? it : it.skip)(
  'Cloud preserves earlier tracking patches in MySQL',
  async () => {
    const db = await new DataSource({
      type: 'mysql',
      url: mysqlUrl,
      entities: [
        new EntitySchema<Project>({
          name: 'Project',
          target: Project,
          tableName: 'tracking_settings_test',
          columns: {
            id: { type: 'varchar', length: 12, primary: true },
            trackingSettings: { type: 'json', nullable: true },
          },
        }),
      ],
    }).initialize()
    const runner = db.createQueryRunner()
    try {
      await runner.query(
        'CREATE TEMPORARY TABLE tracking_settings_test (id VARCHAR(12) PRIMARY KEY, trackingSettings JSON)',
      )
      const projects: ProjectService = Object.assign(
        Object.create(ProjectService.prototype),
        {
          projectsRepository: runner.manager.getRepository(Project),
        },
      )
      await projects.create({ id })
      await projects.update({ id }, {}, { pageviews: false })
      await projects.update({ id }, {}, { errors: false })
      const stored = await projects.findOne({ where: { id } })
      expect(stored.trackingSettings).toEqual({
        pageviews: false,
        errors: false,
      })
    } finally {
      await runner.release()
      await db.destroy()
    }
  },
)

;(clickhouseLocal ? it : it.skip)(
  'Community preserves earlier tracking patches in ClickHouse',
  async () => {
    const path = mkdtempSync(join(tmpdir(), 'tracking-settings-'))
    const run = ({ query, query_params, clickhouse_settings }: QueryParams) =>
      execFileSync(
        clickhouseLocal,
        [
          '--path',
          path,
          '--database',
          'default',
          '--format',
          'JSON',
          ...Object.entries(query_params ?? {}).map(
            ([key, value]) => `--param_${key}=${value}`,
          ),
          ...Object.entries(clickhouse_settings ?? {}).map(([key, value]) => {
            const setting =
              key === 'wait_end_of_query' ? 'http_wait_end_of_query' : key
            return `--${setting}=${value}`
          }),
          '--query',
          query,
        ],
        { encoding: 'utf8' },
      )
    try {
      run({
        query:
          "CREATE TABLE project (id FixedString(12), active Int8 DEFAULT 1, trackingSettings String DEFAULT '{}') ENGINE = MergeTree ORDER BY id",
      })
      run({
        query: 'INSERT INTO project (id) VALUES ({id:FixedString(12)})',
        query_params: { id },
      })
      mockClickhouse.command.mockImplementation(run)
      mockClickhouse.query.mockImplementation(async (params) => ({
        json: () => JSON.parse(run(params)),
      }))
      await updateProjectClickhouse(
        { id },
        { trackingPatch: { pageviews: false } },
      )
      await updateProjectClickhouse(
        { id, active: 0 },
        { trackingPatch: { errors: false } },
      )
      const stored = await getProjectClickhouse(id)
      expect(stored.active).toBe(0)
      expect(JSON.parse(stored.trackingSettings as string)).toEqual({
        pageviews: false,
        errors: false,
      })
    } finally {
      rmSync(path, { recursive: true, force: true })
    }
  },
  30_000,
)
