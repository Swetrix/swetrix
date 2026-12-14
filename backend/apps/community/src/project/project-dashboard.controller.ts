import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { randomUUID } from 'node:crypto'

import { ApiKeyAccess } from '../api-key/api-key-access.decorator'
import { Auth } from '../auth/decorators'
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator'
import { ProjectIdDto } from './dto/project-id.dto'
import {
  parseDashboard,
  ProjectDashboardIdDto,
} from './dto/project-dashboard.dto'
import { ProjectService } from './project.service'
import { ProjectDashboardRepository } from './project-dashboard.repository'

@ApiBearerAuth()
@ApiTags('Project dashboards')
@Controller([
  'project/:projectId/dashboards',
  'v1/project/:projectId/dashboards',
])
export class ProjectDashboardController {
  constructor(
    private readonly projects: ProjectService,
    private readonly dashboards: ProjectDashboardRepository,
  ) {}

  private async authorize(
    projectId: string,
    userId: string,
    action: 'read' | 'write',
  ) {
    const project = await this.projects.getFullProject(projectId)
    if (!project) throw new NotFoundException('Project not found')
    if (action === 'write') {
      this.projects.allowedToManage(project, userId)
    } else if (!this.projects.isProjectMember(project, userId)) {
      throw new ForbiddenException('Project membership required')
    }
    return project.id
  }

  @Get()
  @Auth(true)
  @ApiKeyAccess('projects:read', 'params', 'projectId')
  async list(@Param() params: ProjectIdDto, @CurrentUserId() userId: string) {
    const projectId = await this.authorize(params.projectId, userId, 'read')
    return this.dashboards.list(projectId)
  }

  @Post()
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'projectId')
  async create(
    @Param() params: ProjectIdDto,
    @CurrentUserId() userId: string,
    @Body() body: unknown,
  ) {
    const projectId = await this.authorize(params.projectId, userId, 'write')
    const dashboard = { id: randomUUID(), ...parseDashboard(body) }
    await this.dashboards.create(projectId, dashboard)
    return dashboard
  }

  @Patch(':dashboardId')
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'projectId')
  async update(
    @Param() params: ProjectDashboardIdDto,
    @CurrentUserId() userId: string,
    @Body() body: unknown,
  ) {
    const projectId = await this.authorize(params.projectId, userId, 'write')
    const input = parseDashboard(body)
    await this.dashboards.update(projectId, params.dashboardId, input)
    return { id: params.dashboardId, ...input }
  }

  @Delete(':dashboardId')
  @HttpCode(204)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'projectId')
  async delete(
    @Param() params: ProjectDashboardIdDto,
    @CurrentUserId() userId: string,
  ) {
    const projectId = await this.authorize(params.projectId, userId, 'write')
    await this.dashboards.delete(projectId, params.dashboardId)
  }
}
