import { AnalyticsService } from '../analytics/analytics.service'
import { Injectable, Logger } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'

import { SaltService } from '../analytics/salt.service'
import { retentionClickhouse } from '../common/integrations/clickhouse'
import {
  MAX_ANALYTICS_RETENTION_DAYS,
  Project,
} from '../project/entity/project.entity'
import {
  analyticsRetentionCommands,
  RETENTION_BATCH_SIZE,
} from './analytics-retention'

@Injectable()
export class TaskManagerService {
  private readonly logger = new Logger(TaskManagerService.name)

  constructor(
    private readonly saltService: SaltService,
    private readonly analyticsService: AnalyticsService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async regenerateGlobalSalts() {
    await this.saltService.regenerateExpiredSalts()
  }

  @Cron('0 4 * * *', { timeZone: 'UTC', waitForCompletion: true })
  async cleanupExpiredAnalytics() {
    const now = Date.now()
    let after = ''

    while (true) {
      const result = await retentionClickhouse.query({
        query: `SELECT id, analyticsRetentionDays
          FROM project
          WHERE id > {after:String}
            AND analyticsRetentionDays BETWEEN 1 AND {maxDays:UInt16}
          ORDER BY id LIMIT {limit:UInt32}`,
        query_params: {
          after,
          maxDays: MAX_ANALYTICS_RETENTION_DAYS,
          limit: RETENTION_BATCH_SIZE,
        },
      })
      const { data: projects } =
        await result.json<Pick<Project, 'id' | 'analyticsRetentionDays'>>()

      for (const { table, ...command } of analyticsRetentionCommands(
        projects,
        now,
      )) {
        try {
          await retentionClickhouse.command(command)
        } catch (error) {
          this.logger.error(
            `Failed to clean up expired analytics in ${table}`,
            error,
          )
        }
      }

      if (projects.length < RETENTION_BATCH_SIZE) break
      after = projects[projects.length - 1].id
    }
  }

  @Cron(CronExpression.EVERY_10_MINUTES, { waitForCompletion: true })
  async cleanupExpiredSessionReplays() {
    try {
      await this.analyticsService.cleanupExpiredSessionReplays()
    } catch (reason) {
      this.logger.error('Failed to clean up expired session replays', reason)
    }
  }
}
