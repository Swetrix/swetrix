import { Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'

import type { DashboardInput } from './dto/project-dashboard.dto'
import { ProjectDashboard } from './entity/project-dashboard.entity'

@Injectable()
export class ProjectDashboardRepository {
  constructor(
    @InjectRepository(ProjectDashboard)
    private readonly dashboards: Repository<ProjectDashboard>,
  ) {}

  list(projectId: string) {
    return this.dashboards.find({
      select: { id: true, name: true, widgets: true },
      where: { projectId },
      order: { createdAt: 'ASC', id: 'ASC' },
    })
  }

  async create(projectId: string, dashboard: DashboardInput & { id: string }) {
    await this.dashboards.insert({ projectId, ...dashboard })
  }

  async update(projectId: string, id: string, input: DashboardInput) {
    const { affected } = await this.dashboards.update({ projectId, id }, input)
    if (!affected) throw new NotFoundException('Dashboard not found')
  }

  async delete(projectId: string, id: string) {
    const { affected } = await this.dashboards.delete({ projectId, id })
    if (!affected) throw new NotFoundException('Dashboard not found')
  }
}
