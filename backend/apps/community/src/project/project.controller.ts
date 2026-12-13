import type { Response } from 'express'
import { ApiKeyAccess } from '../api-key/api-key-access.decorator'
import { ApiKeyPrincipal } from '../api-key/api-key.types'
import { getIdempotencyRequest } from '../common/idempotency'
import { createIdempotently } from './create-idempotency'
import {
  Controller,
  Body,
  Query,
  Param,
  Get,
  Post,
  Put,
  Delete,
  BadRequestException,
  ForbiddenException,
  HttpCode,
  NotFoundException,
  Header,
  Headers,
  UnauthorizedException,
  Patch,
  HttpStatus,
  ParseIntPipe,
  ConflictException,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common'
import { randomUUID } from 'crypto'
import {
  ApiTags,
  ApiQuery,
  ApiHeader,
  ApiResponse,
  ApiBearerAuth,
  ApiOperation,
  ApiOkResponse,
  ApiNoContentResponse,
} from '@nestjs/swagger'
import _isEmpty from 'lodash/isEmpty'
import _map from 'lodash/map'
import _trim from 'lodash/trim'
import _size from 'lodash/size'
import _split from 'lodash/split'
import _isBoolean from 'lodash/isBoolean'
import _omit from 'lodash/omit'
import _find from 'lodash/find'
import _isNil from 'lodash/isNil'
import _reduce from 'lodash/reduce'
import _head from 'lodash/head'
import _includes from 'lodash/includes'
import dayjs from 'dayjs'
import { hash } from 'bcrypt'

import { Auth, Public } from '../auth/decorators'
import { AnalyticsService, isValidDate } from '../analytics/analytics.service'
import {
  LEGAL_PID_CHARACTERS,
  PID_LENGTH,
  ProjectService,
  deleteProjectRedis,
  markProjectTrackingMutationUnconfirmed,
} from './project.service'
import { Pagination } from '../common/pagination/pagination'
import { SessionReplayS3Service } from '../analytics/session-replay-s3.service'
import {
  getTrackingPreferences,
  readTrackingSettings,
  isValidTrackingSettings,
} from './tracking-settings'
import { Project } from './entity/project.entity'
import { getProjectDirectory } from './project-directory'
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator'
import {
  ProjectDTO,
  CreateProjectDTO,
  UpdateProjectDto,
  FunnelCreateDTO,
  FunnelUpdateDTO,
  TransferProjectBodyDto,
  AnnotationCreateDTO,
  AnnotationUpdateDTO,
} from './dto'
import { AppLoggerService } from '../logger/logger.service'
import { isValidPID, CAPTCHA_SECRET_KEY_LENGTH } from '../common/constants'
import { clickhouse } from '../common/integrations/clickhouse'
import {
  getProjectClickhouse,
  getProjectsClickhouse,
  createProjectClickhouse,
  updateProjectClickhouse,
  canCacheTrackingSettings,
  deleteProjectClickhouse,
  getFunnelsClickhouse,
  deleteFunnelClickhouse,
  createFunnelClickhouse,
  updateFunnelClickhouse,
  findProjectViewClickhouse,
  deleteProjectViewClickhouse,
  createProjectViewClickhouse,
  findProjectViewsClickhouse,
  doesProjectViewExistClickhouse,
  updateProjectViewClickhouse,
  getFunnelClickhouse,
  generateRandomId,
  findProjectShareClickhouse,
  findProjectSharesByUserClickhouse,
  findProjectShareByUserAndProjectClickhouse,
  createProjectShareClickhouse,
  updateProjectShareClickhouse,
  deleteProjectShareClickhouse,
  deleteProjectSharesByProjectClickhouse,
  ClickhouseProjectShare,
  getAnnotationsClickhouse,
  getAnnotationClickhouse,
  createAnnotationClickhouse,
  updateAnnotationClickhouse,
  deleteAnnotationClickhouse,
  getPinnedProjectsClickhouse,
  pinProjectClickhouse,
  unpinProjectClickhouse,
  generateRandomString,
} from '../common/utils'
import { Funnel } from './entity/funnel.entity'
import { ProjectViewEntity } from './entity/project-view.entity'
import { ProjectViewIdsDto } from './dto/project-view-ids.dto'
import { ProjectIdDto } from './dto/project-id.dto'
import { CreateProjectViewDto } from './dto/create-project-view.dto'
import { UpdateProjectViewDto } from './dto/update-project-view.dto'
import { UserService } from '../user/user.service'
import { MailerService } from '../mailer/mailer.service'
import { LetterTemplate } from '../mailer/letter'

@ApiTags('Project')
@Controller(['project', 'v1/project'])
export class ProjectController {
  constructor(
    private readonly projectService: ProjectService,
    private readonly replayStorage: SessionReplayS3Service,
    private readonly analyticsService: AnalyticsService,
    private readonly logger: AppLoggerService,
    private readonly userService: UserService,
    private readonly mailerService: MailerService,
  ) {}

  @ApiBearerAuth()
  @Get('/directory')
  @ApiOperation({
    summary: 'Discover accessible projects and their basic metadata',
  })
  @ApiQuery({ name: 'take', required: false, type: Number })
  @ApiQuery({ name: 'skip', required: false, type: Number })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'id', required: false, type: String })
  @Auth(true)
  @ApiKeyAccess('projects:read', 'projectDirectory')
  projectDirectory(
    @Req() request: { user: { apiKeyAccess?: ApiKeyPrincipal } },
    @CurrentUserId() userId: string,
    @Query('take', new ParseIntPipe({ optional: true })) take = 25,
    @Query('skip', new ParseIntPipe({ optional: true })) skip = 0,
    @Query('search') search?: string,
    @Query('id') id?: string,
  ) {
    if (take < 1 || take > 100 || skip < 0 || skip > 50_000) {
      throw new BadRequestException(
        'take must be 1–100 and skip must be 0–50000',
      )
    }
    if (
      search !== undefined &&
      (typeof search !== 'string' || search.length > 100)
    ) {
      throw new BadRequestException(
        'search must be a string of at most 100 characters',
      )
    }
    if (id !== undefined && (typeof id !== 'string' || !isValidPID(id))) {
      throw new BadRequestException('Invalid project ID')
    }
    return getProjectDirectory(
      userId,
      { take, skip, search: search?.trim(), id },
      request.user.apiKeyAccess,
    )
  }

  @Get('/')
  @ApiQuery({ name: 'take', required: false })
  @ApiQuery({ name: 'skip', required: false })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({
    name: 'sort',
    required: false,
    type: String,
  })
  @ApiResponse({ status: 200, type: [Project] })
  @Auth(true)
  @ApiKeyAccess('projects:read', 'list', 'pid', ['funnels:read'])
  async get(
    @Req() request: { apiKeyProjectIds?: string[] },
    @CurrentUserId() userId: string,
    @Query('take', new ParseIntPipe({ optional: true })) take?: number,
    @Query('skip', new ParseIntPipe({ optional: true })) skip?: number,
    @Query('search') search?: string,
    @Query('sort')
    sort?: 'alpha_asc' | 'alpha_desc' | 'date_asc' | 'date_desc',
  ): Promise<Pagination<Project> | Project[] | object> {
    this.logger.log({ userId, take, skip, sort }, 'GET /project')

    // 1) Load projects owned by the user
    const chResults = await getProjectsClickhouse(userId, search, sort)
    const ownedProjects = _map(
      chResults,
      this.projectService.formatFromClickhouse,
    )

    let sharesByProjectId: Record<string, any> = {}
    let sharedProjects: Project[] = []

    if (userId) {
      const rawShares = await findProjectSharesByUserClickhouse(userId, search)
      sharesByProjectId = (rawShares || []).reduce((acc: any, row: any) => {
        acc[row.projectId] = {
          id: row.id,
          role: row.role,
          confirmed: Boolean(row.confirmed),
        }
        return acc
      }, {})

      // 2) Build formatted "shared" projects (including unaccepted ones)
      sharedProjects = _map(rawShares, (row: any) =>
        this.projectService.formatFromClickhouse({
          id: row.projectId,
          name: row.projectName,
          origins: row.projectOrigins,
          ipBlacklist: row.projectIpBlacklist,
          countryBlacklist: row.projectCountryBlacklist,
          active: row.projectActive,
          public: row.projectPublic,
          isPasswordProtected: row.projectIsPasswordProtected,
          botsProtectionLevel: row.projectBotsProtectionLevel,
          trackingSettings: row.projectTrackingSettings,
          created: row.projectCreated,
          // These fields are not needed for the dashboard list, set to null
          adminId: null,
          passwordHash: null,
        }),
      )
    }

    // 3) Combine owned and shared projects, remove duplicates (prefer owned)
    const combinedProjectsMap: Record<string, Project> = {}

    _map(ownedProjects, (p) => {
      combinedProjectsMap[p.id] = p
    })

    _map(sharedProjects, (p) => {
      if (!combinedProjectsMap[p.id]) {
        combinedProjectsMap[p.id] = p
      }
    })

    let combinedProjects = _map(combinedProjectsMap, (p) => p)
    if (request.apiKeyProjectIds)
      combinedProjects = combinedProjects.filter((project) =>
        request.apiKeyProjectIds.includes(project.id),
      )

    // Get pinned project IDs to mark shared projects as pinned too
    const pinnedProjectIds = await getPinnedProjectsClickhouse(userId)

    // Always sort by pinned first, then by the requested sort criteria
    combinedProjects = [...combinedProjects].sort((a: any, b: any) => {
      // First, sort by pinned status (pinned projects first)
      // Check pinnedProjectIds array - this is the source of truth
      const aIsPinned = _includes(pinnedProjectIds, a.id)
      const bIsPinned = _includes(pinnedProjectIds, b.id)

      if (aIsPinned && !bIsPinned) return -1
      if (!aIsPinned && bIsPinned) return 1

      // Then apply the secondary sort
      if (sort === 'alpha_asc') {
        return (a.name || '').localeCompare(b.name || '')
      }
      if (sort === 'alpha_desc') {
        return (b.name || '').localeCompare(a.name || '')
      }
      if (sort === 'date_asc') {
        return (a.created || '').localeCompare(b.created || '')
      }
      if (sort === 'date_desc') {
        return (b.created || '').localeCompare(a.created || '')
      }
      // Default to alphabetical ascending
      return (a.name || '').localeCompare(b.name || '')
    })

    // Calculate total before pagination
    const total = _size(combinedProjects)

    // Apply pagination first to avoid fetching unnecessary data
    const paginatedProjects =
      take !== undefined
        ? combinedProjects.slice(skip || 0, (skip || 0) + take)
        : combinedProjects

    // Only fetch additional data for paginated projects
    const paginatedPids = _map(paginatedProjects, ({ id }) => id)

    const pidsWithData =
      await this.projectService.getPIDsWhereAnalyticsDataExists(paginatedPids)

    const pidsWithErrorData =
      await this.projectService.getPIDsWhereErrorsDataExists(paginatedPids)

    const funnelsData = await Promise.allSettled(
      pidsWithData.map(async (pid) => {
        return {
          pid,
          data: await getFunnelsClickhouse(pid),
        }
      }),
    )

    const funnelsMap = _reduce(
      funnelsData,
      // @ts-expect-error This one is super sus, take a look at this in future
      (acc, { status, value }) => {
        if (status !== 'fulfilled') {
          return acc
        }

        return {
          ...acc,
          [value.pid]: this.projectService.formatFunnelsFromClickhouse(
            value.data,
          ),
        }
      },
      {},
    )

    const results = _map(paginatedProjects, (project) => {
      const userShare = sharesByProjectId[project.id]
      const isOwner = userId && project.adminId === userId
      const role = isOwner
        ? 'owner'
        : userShare
          ? userShare.role
          : userId
            ? 'viewer'
            : 'viewer'
      const isAccessConfirmed = isOwner
        ? true
        : userShare
          ? Boolean(userShare.confirmed)
          : true

      const projectShare = userShare
        ? [
            {
              id: userShare.id,
              role: userShare.role,
              confirmed: Boolean(userShare.confirmed),
              user: { id: userId },
            },
          ]
        : undefined

      return {
        ..._omit(project, [
          'passwordHash',
          'captchaSecretKey',
          'trackingSettings',
        ]),
        ...(isAccessConfirmed &&
          (role === 'owner' || role === 'admin') && {
            trackingSettings: readTrackingSettings(project.trackingSettings),
          }),
        share: projectShare,
        funnels: funnelsMap[project.id],
        isDataExists: _includes(pidsWithData, project?.id),
        isErrorDataExists: _includes(pidsWithErrorData, project?.id),
        isPinned: _includes(pinnedProjectIds, project?.id),
        role,
        isLocked: false,
        isAccessConfirmed,
      }
    })

    return {
      results,
      page_total: _size(results),
      total,
    }
  }

  @ApiBearerAuth()
  @Post('/:id/pin')
  @ApiOperation({ summary: 'Pin a project to the top of the dashboard' })
  @ApiResponse({ status: 200, description: 'Project pinned successfully' })
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'id')
  async pinProject(
    @Param('id') projectId: string,
    @CurrentUserId() userId: string,
  ): Promise<void> {
    this.logger.log({ projectId, userId }, 'POST /project/:id/pin')

    if (!isValidPID(projectId)) {
      throw new BadRequestException('The provided project ID is incorrect')
    }

    const project = await this.projectService.getFullProject(projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToView(project, userId)

    await pinProjectClickhouse(userId, projectId)
  }

  @ApiBearerAuth()
  @Delete('/:id/pin')
  @ApiOperation({ summary: 'Unpin a project from the top of the dashboard' })
  @ApiResponse({ status: 200, description: 'Project unpinned successfully' })
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'id')
  async unpinProject(
    @Param('id') projectId: string,
    @CurrentUserId() userId: string,
  ): Promise<void> {
    this.logger.log({ projectId, userId }, 'DELETE /project/:id/pin')

    if (!isValidPID(projectId)) {
      throw new BadRequestException('The provided project ID is incorrect')
    }

    const project = await this.projectService.getFullProject(projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToView(project, userId)

    await unpinProjectClickhouse(userId, projectId)
  }

  @Post('transfer')
  @Auth()
  async transferProject(
    @Body() body: TransferProjectBodyDto,
    @CurrentUserId() userId: string,
  ) {
    this.logger.log({ body }, 'POST /project/transfer')

    const project = await this.projectService.getOwnProject(
      body.projectId,
      userId,
    )

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    const newAdmin = await this.userService.findOne({
      email: body.email,
    })

    if (_isEmpty(newAdmin)) {
      throw new NotFoundException('User not found.')
    }

    if (project.adminId === newAdmin.id) {
      throw new ConflictException('You cannot transfer project to yourself.')
    }

    await this.projectService.confirmTransferProject(
      body.projectId,
      newAdmin.id,
      project.adminId,
    )
  }

  @ApiBearerAuth()
  @Post('/:pid/share')
  @HttpCode(200)
  @Auth()
  async share(
    @Param('pid') pid: string,
    @Body() body: { email: string; role: 'admin' | 'viewer' },
    @CurrentUserId() userId: string,
  ) {
    this.logger.log({ userId, pid, body }, 'POST /project/:pid/share')

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    if (!body?.email || !['admin', 'viewer'].includes(body.role)) {
      throw new BadRequestException('The provided share is incorrect')
    }

    const inviter = await this.userService.findOne({ id: userId })
    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const invitee = await this.userService.findOne({ email: body.email })

    if (!invitee) {
      throw new BadRequestException(
        `User with email ${body.email} is not registered on Swetrix`,
      )
    }

    if (invitee.id === userId) {
      throw new BadRequestException('You cannot share with yourself')
    }

    const existing = await findProjectShareByUserAndProjectClickhouse(
      invitee.id,
      pid,
    )

    if (existing) {
      throw new BadRequestException(
        `You're already sharing the project with ${invitee.email}`,
      )
    }

    const id = randomUUID()

    await this.mailerService.sendEmail(
      invitee.email,
      LetterTemplate.ProjectInvitation,
      {
        email: inviter.email,
        name: project.name,
        role: body.role,
      },
    )

    await createProjectShareClickhouse({
      id,
      userId: invitee.id,
      projectId: pid,
      role: body.role,
      confirmed: 0,
    })
    await deleteProjectRedis(pid)

    return { id: pid, share: await this.projectService.getProjectShares(pid) }
  }

  @ApiBearerAuth()
  @Put('/share/:shareId')
  @HttpCode(200)
  @Auth()
  async updateShare(
    @Param('shareId') shareId: string,
    @Body() body: { role: 'admin' | 'viewer' },
    @CurrentUserId() userId: string,
  ): Promise<ClickhouseProjectShare> {
    this.logger.log({ userId, shareId, body }, 'PUT /project/share/:shareId')

    if (!body?.role || !['admin', 'viewer'].includes(body.role)) {
      throw new BadRequestException('The provided ShareUpdateDTO is incorrect')
    }

    const share = await findProjectShareClickhouse(shareId)

    if (!share) {
      throw new BadRequestException(`Share with ID ${shareId} does not exist`)
    }

    const project = await this.projectService.getFullProject(share.projectId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    await updateProjectShareClickhouse(shareId, { role: body.role })
    await deleteProjectRedis(share.projectId)

    return await findProjectShareClickhouse(shareId)
  }

  @ApiBearerAuth()
  @Post('/')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiResponse({ status: 201, type: Project })
  @Auth(true)
  @ApiKeyAccess('projects:write', 'create', 'pid')
  async create(
    @Body() projectDTO: CreateProjectDTO,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') key?: string,
  ): Promise<Project> {
    this.logger.log({ projectDTO, userId }, 'POST /project')

    const request = getIdempotencyRequest(
      userId,
      'create_project',
      key,
      projectDTO,
    )
    const projects = await getProjectsClickhouse(userId)

    this.projectService.validateProject(projectDTO as ProjectDTO, true)

    let pid = generateRandomId(LEGAL_PID_CHARACTERS, PID_LENGTH)

    while (!this.projectService.isPIDUnique(projects, pid)) {
      pid = generateRandomId(LEGAL_PID_CHARACTERS, PID_LENGTH)
    }

    const project = new Project()
    project.id = pid
    project.name = _trim(projectDTO.name)
    project.websiteUrl = projectDTO.websiteUrl
      ? _trim(projectDTO.websiteUrl)
      : null

    return createIdempotently(
      request,
      { table: 'project', userId },
      project,
      () =>
        createProjectClickhouse(
          { ...project, adminId: userId },
          Boolean(request),
        ),
    )
  }

  @ApiBearerAuth()
  @Delete('/reset/:id')
  @HttpCode(204)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'id')
  @ApiResponse({ status: 204, description: 'Empty body' })
  async reset(
    @Param('id') id: string,
    @CurrentUserId() userId: string,
  ): Promise<any> {
    this.logger.log({ userId, id }, 'DELETE /project/reset/:id')
    if (!isValidPID(id)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getOwnProject(id, userId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    try {
      await clickhouse.command({
        query: `ALTER TABLE events DELETE WHERE pid={pid:FixedString(12)} AND type IN ('pageview', 'custom_event')`,
        query_params: { pid: id },
      })
      await clickhouse.command({
        query: 'ALTER TABLE bot_blocks DELETE WHERE pid={pid:FixedString(12)}',
        query_params: { pid: id },
      })
      return 'Project reset successfully'
    } catch (e) {
      this.logger.error(e)
      return 'Error while resetting your project'
    }
  }

  @ApiBearerAuth()
  @Post('/secret-gen/:pid')
  @HttpCode(200)
  @Auth()
  @ApiResponse({ status: 200, description: 'A regenerated CAPTCHA secret key' })
  async secretGen(
    @Param('pid') pid: string,
    @CurrentUserId() uid: string,
  ): Promise<any> {
    this.logger.log({ uid, pid }, 'POST /project/secret-gen/:pid')

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, uid)

    const secret = generateRandomString(CAPTCHA_SECRET_KEY_LENGTH)

    await updateProjectClickhouse({ id: pid, captchaSecretKey: secret })

    await deleteProjectRedis(pid)

    return { captchaSecretKey: secret }
  }

  @ApiBearerAuth()
  @Delete('/secret-gen/:pid')
  @HttpCode(200)
  @Auth()
  @ApiResponse({ status: 200, description: 'CAPTCHA secret key deleted' })
  async deleteSecretKey(
    @Param('pid') pid: string,
    @CurrentUserId() uid: string,
  ): Promise<void> {
    this.logger.log({ uid, pid }, 'DELETE /project/secret-gen/:pid')

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, uid)

    await updateProjectClickhouse({ id: pid, captchaSecretKey: null })

    await deleteProjectRedis(pid)
  }

  @Post('/funnel')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiResponse({ status: 201 })
  @Auth(true)
  @ApiKeyAccess('funnels:write', 'body', 'pid')
  async createFunnel(
    @Body() funnelDTO: FunnelCreateDTO,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') key?: string,
  ): Promise<any> {
    this.logger.log({ funnelDTO, userId }, 'POST /project/funnel')

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(funnelDTO.pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const request = getIdempotencyRequest(
      userId,
      'create_funnel',
      key,
      funnelDTO,
    )
    const funnel = new Funnel()
    funnel.id = randomUUID()
    funnel.name = funnelDTO.name
    funnel.steps = _map(funnelDTO.steps, _trim) as string[]
    funnel.projectId = funnelDTO.pid

    const formatted = this.projectService.formatFunnelToClickhouse(funnel)

    const response = await createIdempotently(
      request,
      { table: 'funnel', projectId: funnelDTO.pid },
      { ...funnel, pid: funnelDTO.pid },
      () => createFunnelClickhouse(formatted, Boolean(request)),
    )
    return { ...response, project: { id: funnelDTO.pid } }
  }

  @Patch('/funnel')
  @ApiResponse({ status: 200 })
  @Auth(true)
  @ApiKeyAccess('funnels:write', 'body', 'pid')
  async updateFunnel(
    @Body() funnelDTO: FunnelUpdateDTO,
    @CurrentUserId() userId: string,
  ): Promise<void> {
    this.logger.log({ funnelDTO, userId }, 'PATCH /project/funnel')

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(funnelDTO.pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const oldFunnel = this.projectService.formatFunnelFromClickhouse(
      await getFunnelClickhouse(funnelDTO.pid, funnelDTO.id),
    )

    if (!oldFunnel) {
      throw new NotFoundException('Funnel not found.')
    }

    await updateFunnelClickhouse(
      this.projectService.formatFunnelToClickhouse({
        id: funnelDTO.id,
        name: funnelDTO.name,
        steps: funnelDTO.steps,
      } as Funnel),
    )
  }

  @Delete('/funnel/:id/:pid')
  @ApiResponse({ status: 200 })
  @Auth(true)
  @ApiKeyAccess('funnels:write', 'params', 'pid')
  async deleteFunnel(
    @Param('id') id: string,
    @Param('pid') pid: string,
    @CurrentUserId() userId: string,
  ) {
    this.logger.log({ id, userId }, 'PATCH /project/funnel')

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const oldFunnel = await getFunnelClickhouse(pid, id)

    if (!oldFunnel) {
      throw new NotFoundException('Funnel not found.')
    }

    await deleteFunnelClickhouse(id)
  }

  @Get('/funnels/:pid')
  @ApiResponse({ status: 200 })
  @Auth(true)
  @ApiKeyAccess('funnels:read', 'params', 'pid')
  async getFunnels(
    @Param('pid') pid: string,
    @CurrentUserId() userId: string,
    @Headers() headers: { 'x-password'?: string },
  ): Promise<any> {
    this.logger.log({ pid, userId }, 'PATCH /project/funnel')

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    return this.projectService.formatFunnelsFromClickhouse(
      await getFunnelsClickhouse(pid),
    )
  }

  @Post('/annotation')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiResponse({ status: 201 })
  @Auth(true)
  @ApiKeyAccess('annotations:write', 'body', 'pid')
  async createAnnotation(
    @Body() annotationDTO: AnnotationCreateDTO,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') key?: string,
  ): Promise<any> {
    this.logger.log({ annotationDTO, userId }, 'POST /project/annotation')

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(annotationDTO.pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const request = getIdempotencyRequest(
      userId,
      'create_annotation',
      key,
      annotationDTO,
    )
    const annotation = {
      id: randomUUID(),
      date: annotationDTO.date,
      text: annotationDTO.text,
      projectId: annotationDTO.pid,
    }

    return createIdempotently(
      request,
      { table: 'annotation', projectId: annotationDTO.pid },
      annotation,
      () => createAnnotationClickhouse(annotation, Boolean(request)),
    )
  }

  @Patch('/annotation')
  @ApiResponse({ status: 200 })
  @Auth(true)
  @ApiKeyAccess('annotations:write', 'body', 'pid')
  async updateAnnotation(
    @Body() annotationDTO: AnnotationUpdateDTO,
    @CurrentUserId() userId: string,
  ): Promise<void> {
    this.logger.log({ annotationDTO, userId }, 'PATCH /project/annotation')

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(annotationDTO.pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const oldAnnotation = await getAnnotationClickhouse(
      annotationDTO.pid,
      annotationDTO.id,
    )

    if (!oldAnnotation) {
      throw new NotFoundException('Annotation not found.')
    }

    await updateAnnotationClickhouse({
      id: annotationDTO.id,
      date: annotationDTO.date,
      text: annotationDTO.text,
    })
  }

  @Delete('/annotation/:id/:pid')
  @ApiResponse({ status: 200 })
  @Auth(true)
  @ApiKeyAccess('annotations:write', 'params', 'pid')
  async deleteAnnotation(
    @Param('id') id: string,
    @Param('pid') pid: string,
    @CurrentUserId() userId: string,
  ): Promise<void> {
    this.logger.log({ id, userId }, 'DELETE /project/annotation')

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const oldAnnotation = await getAnnotationClickhouse(pid, id)

    if (!oldAnnotation) {
      throw new NotFoundException('Annotation not found.')
    }

    await deleteAnnotationClickhouse(id)
  }

  @Get('/annotations/:pid')
  @ApiResponse({ status: 200 })
  @Auth(true, true)
  @ApiKeyAccess('annotations:read', 'params', 'pid')
  async getAnnotations(
    @Param('pid') pid: string,
    @CurrentUserId() userId: string,
    @Headers() headers: { 'x-password'?: string },
  ): Promise<any> {
    this.logger.log({ pid, userId }, 'GET /project/annotations')

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    return getAnnotationsClickhouse(pid)
  }

  @Get('password/:projectId')
  @Auth(true, true)
  @ApiKeyAccess('projects:read', 'params', 'projectId')
  @ApiResponse({ status: 200, type: Project })
  async checkPassword(
    @Param('projectId') projectId: string,
    @CurrentUserId() userId: string,
    @Headers() headers: { 'x-password'?: string },
  ): Promise<boolean> {
    this.logger.log({ projectId }, 'GET /project/password/:projectId')

    const project = await this.projectService.getFullProject(projectId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    try {
      this.projectService.allowedToView(project, userId, headers['x-password'])
    } catch {
      return false
    }

    return true
  }

  @Delete('/partially/:pid')
  @ApiQuery({
    name: 'from',
    required: true,
    description: 'Date in ISO format',
    example: '2020-01-01T00:00:00.000Z',
    type: 'string',
  })
  @ApiQuery({
    name: 'to',
    required: true,
    description: 'Date in ISO format',
    example: '2020-01-01T00:00:00.000Z',
    type: 'string',
  })
  @ApiResponse({ status: 200 })
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'pid')
  async deletePartially(
    @Param('pid') pid: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @CurrentUserId() userId: string,
  ) {
    this.logger.log({ from, to, pid, userId }, 'DELETE /partially/:id')

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    from = _head(_split(from, 'T'))
    to = _head(_split(to, 'T'))

    if (!isValidDate(from)) {
      throw new BadRequestException("The provided 'from' date is incorrect")
    }

    if (!isValidDate(to)) {
      throw new BadRequestException("The provided 'to' date is incorrect")
    }

    from = dayjs(from).format('YYYY-MM-DD')
    to = dayjs(to).format('YYYY-MM-DD 23:59:59')

    await this.projectService.removeDataFromClickhouse(pid, from, to)
  }

  @Delete('/:id')
  @HttpCode(204)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'id')
  @ApiResponse({ status: 204, description: 'Empty body' })
  async delete(
    @Param('id') id: string,
    @CurrentUserId() userId: string,
  ): Promise<any> {
    this.logger.log({ userId, id }, 'DELETE /project/:id')
    if (!isValidPID(id)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getOwnProject(id, userId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    try {
      await this.analyticsService.deleteData(id, '[]', null, null, [
        'session_replay',
      ])
      await clickhouse.command({
        query: `ALTER TABLE events DELETE WHERE pid={pid:FixedString(12)} AND type IN ('pageview', 'custom_event', 'outbound', 'error', 'performance', 'captcha')`,
        query_params: { pid: id },
      })
      await clickhouse.command({
        query: 'ALTER TABLE bot_blocks DELETE WHERE pid={pid:FixedString(12)}',
        query_params: { pid: id },
      })
      await clickhouse.command({
        query: `ALTER TABLE error_statuses DELETE WHERE pid={pid:FixedString(12)}`,
        query_params: { pid: id },
      })
      await clickhouse.command({
        query: `ALTER TABLE profile_aliases DELETE WHERE pid={pid:FixedString(12)}`,
        query_params: { pid: id },
      })
      await clickhouse.command({
        query: `ALTER TABLE profile_traits DELETE WHERE pid={pid:FixedString(12)}`,
        query_params: { pid: id },
      })
      await deleteProjectSharesByProjectClickhouse(id)
      await deleteProjectClickhouse(id)
      return 'Project deleted successfully'
    } finally {
      await deleteProjectRedis(id)
    }
  }

  @Put('/:id')
  @HttpCode(200)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'id')
  @ApiResponse({ status: 200, type: Project })
  @ApiResponse({
    status: 202,
    description: 'Tracking update awaiting confirmation',
  })
  async update(
    @Param('id') id: string,
    @Body() projectDTO: UpdateProjectDto,
    @CurrentUserId() userId: string,
    @Req() request: { user: { apiKeyAccess?: ApiKeyPrincipal } },
    @Res({ passthrough: true }) response: Response,
  ): Promise<any> {
    this.logger.log({ projectDTO, userId, id }, 'PUT /project/:id')
    this.projectService.validateProject(projectDTO)

    const updateRetention = projectDTO.analyticsRetentionDays !== undefined
    if (updateRetention && request.user.apiKeyAccess) {
      throw new ForbiddenException('API keys cannot change analytics retention')
    }

    const project = updateRetention
      ? await this.projectService.getOwnProject(id, userId)
      : await this.projectService.getFullProject(id)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const { trackingSettings } = projectDTO
    if (trackingSettings !== undefined) {
      if (!isValidTrackingSettings(trackingSettings)) {
        throw new BadRequestException('Invalid tracking settings')
      }
      if (
        trackingSettings.sessionReplay &&
        !this.replayStorage.isConfigured()
      ) {
        throw new ForbiddenException(
          'Session replay is unavailable for this project',
        )
      }
    }

    const changes: Partial<Project> = {}
    if (_isBoolean(projectDTO.public)) {
      changes.public = projectDTO.public
    }

    if (_isBoolean(projectDTO.active)) {
      changes.active = projectDTO.active
    }

    if (projectDTO.origins !== undefined) {
      if (!projectDTO.origins) {
        changes.origins = []
      } else {
        if (!Array.isArray(projectDTO.origins)) {
          throw new BadRequestException('origins must be an array')
        }

        const MAX_ORIGINS_ITEMS = 1000
        if (projectDTO.origins.length > MAX_ORIGINS_ITEMS) {
          throw new BadRequestException('origins is too large')
        }

        changes.origins = _map(projectDTO.origins, _trim) as string[]
      }
    }

    if (projectDTO.ipBlacklist !== undefined) {
      if (!projectDTO.ipBlacklist) {
        changes.ipBlacklist = []
      } else {
        if (!Array.isArray(projectDTO.ipBlacklist)) {
          throw new BadRequestException('ipBlacklist must be an array')
        }

        const MAX_IP_BLACKLIST_ITEMS = 1000
        if (projectDTO.ipBlacklist.length > MAX_IP_BLACKLIST_ITEMS) {
          throw new BadRequestException('ipBlacklist is too large')
        }

        changes.ipBlacklist = _map(projectDTO.ipBlacklist, _trim) as string[]
      }
    }

    if (projectDTO.ipWhitelist !== undefined) {
      if (!projectDTO.ipWhitelist) {
        changes.ipWhitelist = []
      } else {
        if (!Array.isArray(projectDTO.ipWhitelist)) {
          throw new BadRequestException('ipWhitelist must be an array')
        }

        const MAX_IP_WHITELIST_ITEMS = 1000
        if (projectDTO.ipWhitelist.length > MAX_IP_WHITELIST_ITEMS) {
          throw new BadRequestException('ipWhitelist is too large')
        }

        changes.ipWhitelist = _map(projectDTO.ipWhitelist, _trim) as string[]
      }
    }

    if (projectDTO.countryBlacklist !== undefined) {
      if (projectDTO.countryBlacklist) {
        if (!Array.isArray(projectDTO.countryBlacklist)) {
          throw new BadRequestException('countryBlacklist must be an array')
        }

        if (projectDTO.countryBlacklist.length > 1000) {
          throw new BadRequestException('countryBlacklist is too large')
        }

        changes.countryBlacklist = _map(
          projectDTO.countryBlacklist,
          _trim,
        ) as string[]
      } else {
        changes.countryBlacklist = []
      }
    }

    if (projectDTO.botsProtectionLevel) {
      changes.botsProtectionLevel = projectDTO.botsProtectionLevel
    }

    if (projectDTO.name) {
      changes.name = _trim(projectDTO.name)
    }

    if (_isBoolean(projectDTO.isPasswordProtected)) {
      if (projectDTO.isPasswordProtected) {
        if (projectDTO.password) {
          changes.isPasswordProtected = true
          changes.passwordHash = await hash(projectDTO.password, 10)
        }
      } else {
        changes.isPasswordProtected = false
        changes.passwordHash = null
      }
    }

    if (projectDTO.websiteUrl !== undefined) {
      changes.websiteUrl = projectDTO.websiteUrl
        ? _trim(projectDTO.websiteUrl)
        : null
    }

    if (projectDTO.captchaDifficulty !== undefined) {
      changes.captchaDifficulty = projectDTO.captchaDifficulty
    }

    if (projectDTO.captchaDifficultyMode !== undefined) {
      changes.captchaDifficultyMode = projectDTO.captchaDifficultyMode
    }

    if (projectDTO.sessionReplayRetentionDays !== undefined) {
      changes.sessionReplayRetentionDays = projectDTO.sessionReplayRetentionDays
    }

    if (projectDTO.brandKeywords !== undefined) {
      changes.brandKeywords = projectDTO.brandKeywords
    }

    if (updateRetention) {
      changes.analyticsRetentionDays = projectDTO.analyticsRetentionDays
    }

    const outcome = await updateProjectClickhouse(
      this.projectService.formatToClickhouse({ id, ...changes }),
      {
        ownerId: updateRetention ? userId : undefined,
        trackingPatch: trackingSettings,
      },
    )
    if (outcome === 'unconfirmed') {
      if (!_isEmpty(changes)) await markProjectTrackingMutationUnconfirmed(id)
      response.status(HttpStatus.ACCEPTED)
      return { status: 'unconfirmed' }
    }
    await deleteProjectRedis(id)

    if (updateRetention) {
      const saved = await getProjectClickhouse(id)
      if (
        saved.adminId !== userId ||
        saved.analyticsRetentionDays !== projectDTO.analyticsRetentionDays
      ) {
        throw new ConflictException(
          'Project ownership or retention has changed',
        )
      }
    }

    return {
      ..._omit({ ...project, ...changes }, ['passwordHash']),
      ...getTrackingPreferences(
        project.trackingSettings,
        this.replayStorage.isConfigured(),
        trackingSettings,
      ),
    }
  }

  @Get('/:id')
  @Auth(true, true)
  @ApiKeyAccess('projects:read', 'params', 'id', ['funnels:read'])
  @ApiResponse({ status: 200, type: Project })
  async getOne(
    @Param('id') id: string,
    @CurrentUserId() userId: string,
    @Headers() headers: { 'x-password'?: string },
  ): Promise<Project | object> {
    this.logger.log({ id }, 'GET /project/:id')
    if (!isValidPID(id)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getFullProject(id)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    let allowedToViewNoPassword = false

    try {
      this.projectService.allowedToView(project, userId)
      allowedToViewNoPassword = true
    } catch {
      allowedToViewNoPassword = false
    }

    if (
      !allowedToViewNoPassword &&
      project.isPasswordProtected &&
      _isEmpty(headers['x-password'])
    ) {
      return {
        isPasswordProtected: true,
        id: project.id,
      }
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    const [
      isDataExists,
      isErrorDataExists,
      isCaptchaDataExists,
      isReplayDataExists,
    ] = await Promise.all([
      !_isEmpty(
        await this.projectService.getPIDsWhereAnalyticsDataExists([id]),
      ),
      !_isEmpty(await this.projectService.getPIDsWhereErrorsDataExists([id])),
      !_isEmpty(await this.projectService.getPIDsWhereCaptchaDataExists([id])),
      !_isEmpty(
        await this.projectService.getPIDsWhereSessionReplayDataExists([id]),
      ),
    ])

    const funnels = await getFunnelsClickhouse(id)
    const isOwner = userId && project.adminId === userId
    const userShare =
      userId && project.share.find((entry) => entry.user.id === userId)
    const role = isOwner ? 'owner' : (userShare?.role ?? 'viewer')
    const isAccessConfirmed = isOwner || (userShare?.confirmed ?? true)

    const isManagerRole =
      isAccessConfirmed && (role === 'owner' || role === 'admin')

    return this.projectService.formatFromClickhouse({
      ..._omit(project, [
        'passwordHash',
        'trackingSettings',
        !isManagerRole && 'share',
        !isManagerRole && 'captchaSecretKey',
      ]),
      funnels: this.projectService.formatFunnelsFromClickhouse(funnels),
      ...(isManagerRole &&
        getTrackingPreferences(
          project.trackingSettings,
          this.replayStorage.isConfigured(),
        )),
      isDataExists,
      isErrorDataExists,
      isCaptchaDataExists,
      isReplayDataExists,
      role,
      isLocked: false,
      isAccessConfirmed,
    })
  }

  @Public()
  @Get(':id/tracker-config')
  @Header('Cache-Control', 'no-store')
  async getTrackerConfig(@Param('id') id: string) {
    if (!isValidPID(id)) {
      throw new NotFoundException()
    }
    if (!(await canCacheTrackingSettings(id))) {
      throw new ServiceUnavailableException('Tracking update in progress')
    }

    const result = await clickhouse.query({
      query:
        'SELECT trackingSettings FROM project WHERE id = {id:FixedString(12)} AND active = 1 LIMIT 1',
      query_params: { id },
      clickhouse_settings: { use_query_cache: 0 },
    })
    const {
      data: [project],
    } = await result.json<{ trackingSettings: string }>()
    if (!project) {
      throw new NotFoundException()
    }

    return readTrackingSettings(
      project.trackingSettings,
      this.replayStorage.isConfigured(),
    )
  }

  @ApiOperation({ summary: 'Get project view' })
  @ApiOkResponse({ type: ProjectViewEntity })
  @ApiBearerAuth()
  @Get(':projectId/views/:viewId')
  @Auth(true, true)
  @ApiKeyAccess('projects:read', 'params', 'projectId')
  async getProjectView(
    @Param() params: ProjectViewIdsDto,
    @CurrentUserId() userId: string,
    @Headers() headers: { 'x-password'?: string },
  ) {
    const project = await this.projectService.getFullProject(params.projectId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    return findProjectViewClickhouse(params.projectId, params.viewId)
  }

  @ApiOperation({ summary: 'Create project view' })
  @ApiOkResponse({ type: ProjectViewEntity })
  @ApiBearerAuth()
  @Post(':projectId/views')
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'projectId')
  async createProjectView(
    @Param() params: ProjectIdDto,
    @Body() body: CreateProjectViewDto,
    @CurrentUserId() userId: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(params.projectId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const viewId = randomUUID()

    const { customEvents } = body

    if (!_isEmpty(customEvents)) {
      for (let i = 0; i < _size(customEvents); ++i) {
        const customEvent = customEvents[i]

        customEvents[i] = {
          ...customEvent,
          // @ts-expect-error
          id: randomUUID(),
        }
      }
    }

    await createProjectViewClickhouse(
      // @ts-expect-error
      this.projectService.formatViewToClickhouse({
        ...body,
        customEvents,
        id: viewId,
        projectId: params.projectId,
      }),
    )

    const view = await findProjectViewClickhouse(viewId, params.projectId)

    return this.projectService.formatViewFromClickhouse(view)
  }

  @ApiOperation({ summary: 'Get project views' })
  @ApiOkResponse({ type: ProjectViewEntity })
  @ApiBearerAuth()
  @Get(':projectId/views')
  @Auth(true, true)
  @ApiKeyAccess('projects:read', 'params', 'projectId')
  async getProjectViews(
    @Param() params: ProjectIdDto,
    @CurrentUserId() userId: string,
    @Headers() headers: { 'x-password'?: string },
  ) {
    const project = await this.projectService.getFullProject(params.projectId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    const views = await findProjectViewsClickhouse(params.projectId)

    return this.projectService.formatViewsFromClickhouse(views)
  }

  @ApiOperation({ summary: 'Update project view' })
  @ApiOkResponse({ type: ProjectViewEntity })
  @ApiBearerAuth()
  @Patch(':projectId/views/:viewId')
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'projectId')
  async updateProjectView(
    @Param() params: ProjectViewIdsDto,
    @Body() body: UpdateProjectViewDto,
    @CurrentUserId() userId: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(params.projectId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const viewExists = await doesProjectViewExistClickhouse(
      params.projectId,
      params.viewId,
    )

    if (!viewExists) {
      throw new NotFoundException('View not found.')
    }

    await updateProjectViewClickhouse(
      params.viewId,
      // @ts-expect-error
      this.projectService.formatViewToClickhouse({
        ...body,
        id: params.viewId,
        projectId: params.projectId,
      }),
    )

    const view = await findProjectViewClickhouse(
      params.viewId,
      params.projectId,
    )

    return this.projectService.formatViewFromClickhouse(view)
  }

  @ApiBearerAuth()
  @Delete('/:pid/:shareId')
  @HttpCode(204)
  @Auth()
  async deleteShare(
    @Param('pid') pid: string,
    @Param('shareId') shareId: string,
    @CurrentUserId() userId: string,
  ) {
    this.logger.log({ userId, pid, shareId }, 'DELETE /project/:pid/:shareId')

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    if (!project.share.some((share) => share.id === shareId)) {
      throw new NotFoundException('Share not found on this project')
    }

    await deleteProjectShareClickhouse(shareId, pid)
    await deleteProjectRedis(pid)
  }

  @ApiOperation({ summary: 'Delete project view' })
  @ApiNoContentResponse()
  @ApiBearerAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':projectId/views/:viewId')
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'projectId')
  async deleteProjectView(
    @Param() params: ProjectViewIdsDto,
    @CurrentUserId() userId: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(params.projectId)

    if (_isEmpty(project)) {
      throw new NotFoundException('Project was not found in the database')
    }

    this.projectService.allowedToManage(project, userId)

    const viewExists = await doesProjectViewExistClickhouse(
      params.projectId,
      params.viewId,
    )

    if (!viewExists) {
      throw new NotFoundException('View not found.')
    }

    await deleteProjectViewClickhouse(params.viewId)
  }
}
