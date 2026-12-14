import { Injectable, NotFoundException } from '@nestjs/common'

import { clickhouse } from '../common/integrations/clickhouse'
import type { DashboardInput } from './dto/project-dashboard.dto'

const dashboardWhere =
  'projectId = {projectId:FixedString(12)} AND id = {id:UUID}'

@Injectable()
export class ProjectDashboardRepository {
  async list(projectId: string) {
    const result = await clickhouse.query({
      query: `SELECT id, name, widgets FROM project_dashboard
        WHERE projectId = {projectId:FixedString(12)} ORDER BY createdAt, id`,
      query_params: { projectId },
      format: 'JSONEachRow',
    })
    const rows = await result.json<{
      id: string
      name: string
      widgets: string
    }>()
    return rows.map(({ id, name, widgets }) => ({
      id,
      name,
      widgets: JSON.parse(widgets) as DashboardInput['widgets'],
    }))
  }

  async create(projectId: string, dashboard: DashboardInput & { id: string }) {
    await clickhouse.insert({
      table: 'project_dashboard',
      format: 'JSONEachRow',
      values: [
        { projectId, ...dashboard, widgets: JSON.stringify(dashboard.widgets) },
      ],
    })
  }

  private async assertExists(projectId: string, id: string) {
    const result = await clickhouse.query({
      query: `SELECT 1 FROM project_dashboard WHERE ${dashboardWhere} LIMIT 1`,
      query_params: { projectId, id },
      format: 'JSONEachRow',
    })
    if (!(await result.json()).length)
      throw new NotFoundException('Dashboard not found')
  }

  async update(projectId: string, id: string, input: DashboardInput) {
    await this.assertExists(projectId, id)
    await clickhouse.command({
      query: `ALTER TABLE project_dashboard UPDATE name = {name:String}, widgets = {widgets:String}
        WHERE ${dashboardWhere}`,
      query_params: {
        projectId,
        id,
        name: input.name,
        widgets: JSON.stringify(input.widgets),
      },
      clickhouse_settings: { mutations_sync: '2' },
    })
  }

  async delete(projectId: string, id: string) {
    await this.assertExists(projectId, id)
    await clickhouse.command({
      query: `ALTER TABLE project_dashboard DELETE WHERE ${dashboardWhere}`,
      query_params: { projectId, id },
      clickhouse_settings: { mutations_sync: '2' },
    })
  }
}
