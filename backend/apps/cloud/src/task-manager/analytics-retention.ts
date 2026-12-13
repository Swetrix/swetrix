import type { Project } from '../project/entity/project.entity'

export const RETENTION_BATCH_SIZE = 100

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

export function analyticsRetentionCommands(
  projects: Pick<Project, 'id' | 'analyticsRetentionDays'>[],
  now: number,
) {
  const enabled = projects.filter(
    ({ analyticsRetentionDays: days }) => Number.isInteger(days) && days > 0,
  )
  if (!enabled.length) return []

  const pids = enabled.map(({ id }) => id)
  const cutoffs = enabled.map(
    ({ analyticsRetentionDays }) =>
      Math.floor(now / 1000) - analyticsRetentionDays * 86400,
  )
  const latest = Math.max(...cutoffs)

  // One mutation per table and batch, with a fixed UTC cutoff for each project.
  return Object.entries(timestamps).map(([table, timestamp]) => ({
    table,
    query: `ALTER TABLE ${table} DELETE WHERE pid IN {pids:Array(FixedString(12))}
      AND ${timestamp} < toDateTime({latest:UInt32}, 'UTC')
      AND ${timestamp} < toDateTime(transform(
        pid, {pids:Array(FixedString(12))}, {cutoffs:Array(UInt32)}, toUInt32(0)
      ), 'UTC')`,
    query_params: { pids, cutoffs, latest },
    clickhouse_settings: { mutations_sync: '2' as const },
  }))
}
