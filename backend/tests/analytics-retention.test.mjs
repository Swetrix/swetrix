import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const available = spawnSync('clickhouse-local', ['--version']).status === 0
const now = Date.parse('2026-12-13T04:00:00Z')
const projects = [
  { id: 'aaaaaaaaaaaa', analyticsRetentionDays: 7 },
  { id: 'bbbbbbbbbbbb', analyticsRetentionDays: 14 },
  { id: 'cccccccccccc', analyticsRetentionDays: 0 },
]

const schema = []
const setup = require.resolve('../migrations/clickhouse/setup.js')
require.cache[setup] = {
  exports: {
    dbName: 'analytics',
    databaselessQueriesRunner: (queries) => schema.push(...queries),
    queriesRunner: (queries) => schema.push(...queries),
  },
}
await require('../migrations/clickhouse/initialise_database.js').initialiseDatabase()
delete require.cache[setup]

const timestamps = {
  events: 'created',
  sessions: 'lastSeen',
  error_statuses: 'updated',
  bot_blocks: 'created',
  profile_aliases: 'created',
  profile_traits: 'created',
  feature_flag_evaluations: 'created',
  experiment_exposures: 'created',
}

for (const edition of ['cloud', 'community']) {
  const { analyticsRetentionCommands } = await import(
    `../apps/${edition}/src/task-manager/analytics-retention.ts`
  )

  test(`${edition} skips disabled and unset projects`, () => {
    assert.deepEqual(
      analyticsRetentionCommands([projects[2], { id: 'dddddddddddd' }], now),
      [],
    )
  })

  test(
    `${edition} applies each project's cutoff on the shared ClickHouse schema`,
    { skip: !available },
    () => {
      const commands = analyticsRetentionCommands(projects, now)
      const { pids, cutoffs, latest } = commands[0].query_params
      assert.deepEqual(pids, ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'])
      assert.deepEqual(
        commands.map(({ table }) => table).sort(),
        Object.keys(timestamps).sort(),
      )

      const inserts = Object.entries(timestamps).map(
        ([table, timestamp]) =>
          `INSERT INTO ${table} (pid, ${timestamp}) VALUES
        ('aaaaaaaaaaaa', '2026-12-06 03:59:59'),
        ('aaaaaaaaaaaa', '2026-12-06 04:00:00'),
        ('bbbbbbbbbbbb', '2026-11-29 03:59:59'),
        ('bbbbbbbbbbbb', '2026-12-03 04:00:00'),
        ('cccccccccccc', '2026-11-01 00:00:00'),
        ('dddddddddddd', '2026-11-01 00:00:00')`,
      )
      const checks = Object.entries(timestamps).map(
        ([table, timestamp]) =>
          `SELECT '${table}' AS name, pid, toUnixTimestamp(${timestamp}) AS ts FROM ${table}`,
      )
      const deletes = commands.map(({ query }) => query)
      const result = spawnSync(
        'clickhouse-local',
        [
          '--multiquery',
          '--mutations_sync=2',
          `--param_pids=${JSON.stringify(pids).replaceAll('"', "'")}`,
          `--param_cutoffs=${JSON.stringify(cutoffs)}`,
          `--param_latest=${latest}`,
        ],
        {
          input: [
            ...schema,
            'USE analytics',
            'SYSTEM STOP TTL MERGES',
            ...inserts,
            "INSERT INTO events (pid, created, type, importID) VALUES ('aaaaaaaaaaaa', '2026-11-01 00:00:00', 'custom_event', 2)",
            ...deletes,
            ...deletes,
            `SELECT * FROM (${checks.join(' UNION ALL ')}) ORDER BY name, pid FORMAT JSON`,
          ].join(';\n'),
          timeout: 30000,
          encoding: 'utf8',
        },
      )
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(
        JSON.parse(result.stdout).data,
        Object.keys(timestamps)
          .sort()
          .flatMap((name) =>
            [
              ['aaaaaaaaaaaa', '2026-12-06T04:00:00Z'],
              ['bbbbbbbbbbbb', '2026-12-03T04:00:00Z'],
              ['cccccccccccc', '2026-11-01T00:00:00Z'],
              ['dddddddddddd', '2026-11-01T00:00:00Z'],
            ].map(([pid, time]) => ({
              name,
              pid,
              ts: Date.parse(time) / 1000,
            })),
          ),
      )
    },
  )
}
