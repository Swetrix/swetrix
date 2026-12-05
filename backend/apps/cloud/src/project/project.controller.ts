import { Req } from '@nestjs/common'
import { ApiKeyAccess } from '../api-key/api-key-access.decorator'
import type { ApiKeyPrincipal } from '../api-key/api-key.types'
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
  HttpCode,
  NotFoundException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Header,
  Headers,
  Patch,
  ConflictException,
  UnauthorizedException,
  UnprocessableEntityException,
  ParseIntPipe,
  Ip,
} from '@nestjs/common'
import {
  ApiTags,
  ApiHeader,
  ApiQuery,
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
import _includes from 'lodash/includes'
import _isBoolean from 'lodash/isBoolean'
import _omit from 'lodash/omit'
import _split from 'lodash/split'
import _head from 'lodash/head'
import _filter from 'lodash/filter'
import _find from 'lodash/find'
import dayjs from 'dayjs'

import { hash } from 'bcrypt'
import type { EntityManager } from 'typeorm'
import { getIdempotencyRequest } from '../common/idempotency'
import { IdempotentCreateService } from './idempotent-create.service'
import { parseBrandKeywords } from './gsc.service'
import { Auth, Public } from '../auth/decorators'
import { isValidDate } from '../analytics/analytics.service'
import {
  ProjectService,
  processProjectUser,
  deleteProjectRedis,
  LEGAL_PID_CHARACTERS,
  PID_LENGTH,
} from './project.service'
import { ActionTokenType } from '../action-tokens/action-token.entity'
import { ActionTokensService } from '../action-tokens/action-tokens.service'
import { MailerService } from '../mailer/mailer.service'
import { LetterTemplate } from '../mailer/letter'
import { Pagination } from '../common/pagination/pagination'
import { SessionReplayS3Service } from '../analytics/session-replay-s3.service'
import {
  readTrackingSettings,
  isValidTrackingSettings,
} from './tracking-settings'
import { Project } from './entity/project.entity'
import { ProjectShare, roles } from './entity/project-share.entity'
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator'
import { UserService } from '../user/user.service'
import { AppLoggerService } from '../logger/logger.service'
import {
  isValidPID,
  PROJECT_INVITE_EXPIRE,
  CAPTCHA_SECRET_KEY_LENGTH,
  isDevelopment,
  PRODUCTION_ORIGIN,
  MAX_FUNNELS,
} from '../common/constants'
import { clickhouse } from '../common/integrations/clickhouse'
import {
  checkRateLimit,
  generateRandomId,
  generateRandomString,
  getIPFromHeaders,
} from '../common/utils'
import {
  AddSubscriberParamsDto,
  AddSubscriberBodyDto,
  ConfirmSubscriberInviteParamsDto,
  ConfirmSubscriberInviteQueriesDto,
  GetSubscribersParamsDto,
  GetSubscribersQueriesDto,
  UpdateSubscriberParamsDto,
  UpdateSubscriberBodyDto,
  RemoveSubscriberParamsDto,
  TransferProjectBodyDto,
  ConfirmTransferProjectQueriesDto,
  CancelTransferProjectQueriesDto,
  UpdateProjectDto,
  CreateProjectDTO,
  ProjectDTO,
  ShareDTO,
  ShareUpdateDTO,
  FunnelCreateDTO,
  FunnelUpdateDTO,
  AnnotationCreateDTO,
  AnnotationUpdateDTO,
} from './dto'
import { ProjectsViewsRepository } from './repositories/projects-views.repository'
import { ProjectViewEntity } from './entity/project-view.entity'
import { ProjectIdDto } from './dto/project-id.dto'
import { CreateProjectViewDto } from './dto/create-project-view.dto'
import { UpdateProjectViewDto } from './dto/update-project-view.dto'
import { ProjectViewIdsDto } from './dto/project-view-ids.dto'
import { OrganisationService } from '../organisation/organisation.service'
import { Organisation } from '../organisation/entity/organisation.entity'
import { ProjectOrganisationDto } from './dto/project-organisation.dto'
import { trackCustom } from '../common/analytics'
import { PendingInvitationService } from '../pending-invitation/pending-invitation.service'
import { PendingInvitationType } from '../pending-invitation/pending-invitation.entity'
import {
  PlanCode,
  PlanFeatureCode,
  User,
  getEffectiveAccountLimits,
  getSessionReplayRetentionEntitlement,
} from '../user/entities/user.entity'

const ORIGINS_ITEMS_MAXIMUM = 1000
const BLACKLIST_ITEMS_MAXIMUM = 1000

const isValidShareDTO = (share: ShareDTO): boolean => {
  return !_isEmpty(_trim(share.email)) && _includes(roles, share.role)
}

const isValidUpdateShareDTO = (share: ShareUpdateDTO): boolean => {
  return _includes(roles, share.role)
}

@ApiTags('Project')
@Controller(['project', 'v1/project'])
export class ProjectController {
  constructor(
    private readonly projectService: ProjectService,
    private readonly replayStorage: SessionReplayS3Service,
    private readonly userService: UserService,
    private readonly logger: AppLoggerService,
    private readonly actionTokensService: ActionTokensService,
    private readonly mailerService: MailerService,
    private readonly projectsViewsRepository: ProjectsViewsRepository,
    private readonly organisationService: OrganisationService,
    private readonly pendingInvitationService: PendingInvitationService,
    private readonly idempotentCreate: IdempotentCreateService,
  ) {}

  @ApiBearerAuth()
  @Get('/')
  @ApiQuery({ name: 'take', required: false })
  @ApiQuery({ name: 'skip', required: false })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({
    name: 'timeFrame',
    required: false,
    type: String,
  })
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
    @Query('period')
    period: '1h' | '1d' | '7d' | '4w' | '3M' | '12M' | '24M' | 'all' = '7d',
    @Query('sort')
    sort?: 'alpha_asc' | 'alpha_desc' | 'date_asc' | 'date_desc',
  ): Promise<Pagination<Project> | Project[] | object> {
    this.logger.log(
      {
        userId,
        take,
        skip,
        timeFrame: period,
        sort,
      },
      'GET /project',
    )

    const validPeriods = ['1h', '1d', '7d', '4w', '3M', '12M', '24M', 'all']

    if (!validPeriods.includes(period)) {
      throw new UnprocessableEntityException(
        `The provided timeFrame is incorrect. It should be one of: ${validPeriods.join(', ')}`,
      )
    }

    const paginated = await this.projectService.paginate(
      {
        take,
        skip,
      },
      userId,
      search,
      sort,
      request.apiKeyProjectIds,
    )

    return this.projectService.processDefaultResults(paginated, userId)
  }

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
    if (take < 1 || take > 100 || skip < 0 || skip > 50_000)
      throw new BadRequestException(
        'take must be 1–100 and skip must be 0–50000',
      )
    if (
      search !== undefined &&
      (typeof search !== 'string' || search.length > 100)
    )
      throw new BadRequestException(
        'search must be a string of at most 100 characters',
      )
    if (id !== undefined && (typeof id !== 'string' || !isValidPID(id)))
      throw new BadRequestException('Invalid project ID')

    return this.projectService.getProjectDirectory(
      userId,
      { take, skip, search: search?.trim(), id },
      request.user.apiKeyAccess,
    )
  }

  @ApiBearerAuth()
  @Get('/available-for-organisation')
  @ApiQuery({ name: 'take', required: false })
  @ApiQuery({ name: 'skip', required: false })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiResponse({ status: 200, type: [Project] })
  @Auth(true)
  @ApiKeyAccess('projects:read', 'list', 'pid')
  async getAvailableProjectsForOrganization(
    @Req() request: { apiKeyProjectIds?: string[] },
    @CurrentUserId() userId: string,
    @Query('take', new ParseIntPipe({ optional: true })) take?: number,
    @Query('skip', new ParseIntPipe({ optional: true })) skip?: number,
    @Query('search') search?: string,
  ): Promise<Pagination<Project> | Project[] | object> {
    this.logger.log(
      { userId, take, skip },
      'GET /project/available-for-organisation',
    )

    const paginated = await this.projectService.paginateForOrganisation(
      { take, skip },
      userId,
      search,
      request.apiKeyProjectIds,
    )

    return paginated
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
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ): Promise<void> {
    this.logger.log({ projectId, userId }, 'POST /project/:id/pin')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    if (!isValidPID(projectId)) {
      throw new BadRequestException('The provided project ID is incorrect')
    }

    const project = await this.projectService.getFullProject(projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToView(project, userId)

    await this.projectService.pinProject(userId, projectId)

    await trackCustom(ip, headers['user-agent'], {
      ev: 'PROJECT_PINNED',
    })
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
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ): Promise<void> {
    this.logger.log({ projectId, userId }, 'DELETE /project/:id/pin')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    if (!isValidPID(projectId)) {
      throw new BadRequestException('The provided project ID is incorrect')
    }

    const project = await this.projectService.getFullProject(projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToView(project, userId)

    await this.projectService.unpinProject(userId, projectId)

    await trackCustom(ip, headers['user-agent'], {
      ev: 'PROJECT_UNPINNED',
    })
  }

  @ApiBearerAuth()
  @Post('/')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiResponse({ status: 201, type: Project })
  @Auth(true)
  @ApiKeyAccess('projects:write', 'create', 'pid')
  async create(
    @Body() projectDTO: CreateProjectDTO,
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
    @CurrentUserId() userId: string,
  ): Promise<Omit<Project, 'passwordHash'>> {
    this.logger.log({ name: projectDTO.name, userId }, 'POST /project')
    const ip = getIPFromHeaders(headers) || requestIp || ''

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const initiatingUser = await this.userService.findOne({
      where: { id: userId },
    })

    let user = initiatingUser

    if (projectDTO.organisationId) {
      const canManage = await this.organisationService.canManageOrganisation(
        projectDTO.organisationId,
        userId,
      )

      if (!canManage) {
        throw new ForbiddenException(
          'You are not allowed to add projects to the selected organisation',
        )
      }

      user = await this.organisationService.getOrganisationOwner(
        projectDTO.organisationId,
      )
    }

    if (
      initiatingUser.planCode === PlanCode.none &&
      initiatingUser.hasCompletedOnboarding &&
      !projectDTO.organisationId
    ) {
      throw new HttpException(
        'You need an active subscription to create personal projects. Please start a free trial or subscribe to a plan in your account settings.',
        HttpStatus.PAYMENT_REQUIRED,
      )
    }

    if (user.isAccountBillingSuspended) {
      throw new HttpException(
        'This account is currently suspended, this is because of a billing issue. Please resolve the issue to continue.',
        HttpStatus.PAYMENT_REQUIRED,
      )
    }

    const request = getIdempotencyRequest(
      userId,
      'create_project',
      headers['idempotency-key'],
      projectDTO,
    )
    const { value, created } = await this.idempotentCreate.run(
      request,
      (manager) => this.createProjectForOwner(projectDTO, user, manager),
      async (project, manager) => {
        const [accessible] = await manager.query(
          'SELECT id FROM project WHERE id = ? AND adminId = ? AND organisationId <=> ?',
          [project.id, user.id, projectDTO.organisationId ?? null],
        )
        if (!accessible)
          throw new ForbiddenException(
            'The previously created project is no longer accessible.',
          )
      },
    )
    if (created)
      await trackCustom(ip, headers['user-agent'], { ev: 'PROJECT_CREATED' })
    return value
  }

  private async createProjectForOwner(
    projectDTO: CreateProjectDTO,
    user: User,
    manager?: EntityManager,
  ) {
    const projectCount = await this.projectService.countByAdminId(
      user.id,
      manager,
    )
    const { effectiveProjectLimit } = getEffectiveAccountLimits(user)

    if (projectCount >= effectiveProjectLimit) {
      throw new ForbiddenException(
        `You cannot create more than ${effectiveProjectLimit} projects on your account plan. Please upgrade to be able to create more projects.`,
      )
    }

    this.projectService.validateProject(projectDTO as ProjectDTO, true)

    let pid = generateRandomId(LEGAL_PID_CHARACTERS, PID_LENGTH)

    while (!(await this.projectService.isPIDUnique(pid, manager))) {
      pid = generateRandomId(LEGAL_PID_CHARACTERS, PID_LENGTH)
    }

    try {
      const project = {
        id: pid,
        name: _trim(projectDTO.name),
        websiteUrl: projectDTO.websiteUrl ? _trim(projectDTO.websiteUrl) : null,
        origins: [],
        active: true,

        admin: {
          id: user.id,
        },
      } as Project

      if (projectDTO.organisationId) {
        project.organisation = {
          id: projectDTO.organisationId,
        } as Organisation
      }

      if (projectDTO.isPasswordProtected && projectDTO.password) {
        project.isPasswordProtected = true
        project.passwordHash = await hash(projectDTO.password, 10)
      }

      const newProject = await this.projectService.create(project, manager)
      return _omit(newProject, ['passwordHash'])
    } catch (reason) {
      console.error('[ERROR] Failed to create a new project:')
      console.error(reason)
      throw new BadRequestException('Failed to create a new project')
    }
  }

  @Post('/funnel')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiResponse({ status: 201 })
  @Auth(true)
  @ApiKeyAccess('funnels:write', 'body', 'pid')
  async createFunnel(
    @Body() funnelDTO: FunnelCreateDTO,
    @CurrentUserId() userId: string,
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ): Promise<any> {
    this.logger.log({ funnelDTO, userId }, 'POST /project/funnel')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const user = await this.userService.findOne({
      where: { id: userId },
    })

    if (!user.isActive) {
      throw new ForbiddenException('Please, verify your email address first')
    }

    if (user.isAccountBillingSuspended) {
      throw new HttpException(
        'This account is currently suspended, this is because of a billing issue. Please resolve the issue to continue.',
        HttpStatus.PAYMENT_REQUIRED,
      )
    }

    const project = await this.projectService.getFullProject(funnelDTO.pid, [
      'funnels',
    ])

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    this.projectService.allowedToManage(project, userId)

    const request = getIdempotencyRequest(
      userId,
      'create_funnel',
      headers['idempotency-key'],
      funnelDTO,
    )
    const { value, created } = await this.idempotentCreate.run(
      request,
      (manager) => {
        if (_size(project.funnels) >= MAX_FUNNELS) {
          throw new ForbiddenException(
            `You cannot create more than ${MAX_FUNNELS}. Please contact us to increase the limit.`,
          )
        }
        return this.projectService.createFunnel(project.id, funnelDTO, manager)
      },
    )
    if (created) {
      await trackCustom(ip, headers['user-agent'], {
        ev: 'FUNNEL_CREATED',
        meta: { steps_quantity: funnelDTO.steps.length },
      })
    }
    return value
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

    const user = await this.userService.findOne({
      where: { id: userId },
    })

    if (!user.isActive) {
      throw new ForbiddenException('Please, verify your email address first')
    }

    if (user.isAccountBillingSuspended) {
      throw new HttpException(
        'This account is currently suspended, this is because of a billing issue. Please resolve the issue to continue.',
        HttpStatus.PAYMENT_REQUIRED,
      )
    }

    const project = await this.projectService.getFullProject(funnelDTO.pid)

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    this.projectService.allowedToManage(project, userId)

    const oldFunnel = await this.projectService.getFunnel(
      funnelDTO.id,
      project.id,
    )

    if (!oldFunnel) {
      throw new NotFoundException('Funnel not found.')
    }

    await this.projectService.updateFunnel({
      id: funnelDTO.id,
      name: funnelDTO.name,
      steps: funnelDTO.steps,
    } as FunnelUpdateDTO)
  }

  @Delete('/funnel/:id/:pid')
  @ApiResponse({ status: 200 })
  @Auth(true)
  @ApiKeyAccess('funnels:write', 'params', 'pid')
  async deleteFunnel(
    @Param('id') id: string,
    @Param('pid') pid: string,
    @CurrentUserId() userId: string,
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ): Promise<void> {
    this.logger.log({ id, userId }, 'PATCH /project/funnel')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(pid)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToManage(project, userId)

    const oldFunnel = await this.projectService.getFunnel(id, project.id)

    if (!oldFunnel) {
      throw new NotFoundException('Funnel not found.')
    }

    await this.projectService.deleteFunnel(id)

    await trackCustom(ip, headers['user-agent'], {
      ev: 'FUNNEL_DELETED',
      meta: {
        steps_quantity: oldFunnel.steps.length,
      },
    })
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

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    return this.projectService.getFunnels(project.id)
  }

  @Post('/annotation')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiResponse({ status: 201 })
  @Auth(true)
  @ApiKeyAccess('annotations:write', 'body', 'pid')
  async createAnnotation(
    @Body() annotationDTO: AnnotationCreateDTO,
    @CurrentUserId() userId: string,
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ): Promise<any> {
    this.logger.log({ annotationDTO, userId }, 'POST /project/annotation')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    if (!userId) {
      throw new UnauthorizedException('Please auth first')
    }

    const user = await this.userService.findOne({
      where: { id: userId },
    })

    if (!user.isActive) {
      throw new ForbiddenException('Please, verify your email address first')
    }

    const project = await this.projectService.getFullProject(annotationDTO.pid)

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    this.projectService.allowedToManage(project, userId)

    const request = getIdempotencyRequest(
      userId,
      'create_annotation',
      headers['idempotency-key'],
      annotationDTO,
    )
    const { value, created } = await this.idempotentCreate.run(
      request,
      (manager) =>
        this.projectService.createAnnotation(
          project.id,
          annotationDTO,
          manager,
        ),
    )
    if (created) {
      await trackCustom(ip, headers['user-agent'], {
        ev: 'ANNOTATION_CREATED',
        meta: { length: annotationDTO.text.length },
      })
    }
    return value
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

    const user = await this.userService.findOne({
      where: { id: userId },
    })

    if (!user.isActive) {
      throw new ForbiddenException('Please, verify your email address first')
    }

    const project = await this.projectService.getFullProject(annotationDTO.pid)

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    this.projectService.allowedToManage(project, userId)

    const oldAnnotation = await this.projectService.getAnnotation(
      annotationDTO.id,
      project.id,
    )

    if (!oldAnnotation) {
      throw new NotFoundException('Annotation not found.')
    }

    await this.projectService.updateAnnotation(annotationDTO)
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

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToManage(project, userId)

    const oldAnnotation = await this.projectService.getAnnotation(
      id,
      project.id,
    )

    if (!oldAnnotation) {
      throw new NotFoundException('Annotation not found.')
    }

    await this.projectService.deleteAnnotation(id)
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

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    return this.projectService.getAnnotations(project.id)
  }

  @ApiBearerAuth()
  @Delete('/reset/:id')
  @HttpCode(204)
  @Auth()
  @ApiResponse({ status: 204, description: 'Empty body' })
  async reset(
    @Param('id') id: string,
    @CurrentUserId() uid: string,
  ): Promise<any> {
    this.logger.log({ uid, id }, 'DELETE /project/reset/:id')
    if (!isValidPID(id)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getOwnProject(id, uid)

    if (_isEmpty(project)) {
      throw new NotFoundException(`Project with ID ${id} does not exist`)
    }

    const queries = [
      'ALTER TABLE events DELETE WHERE pid={pid:FixedString(12)}',
      'ALTER TABLE error_statuses DELETE WHERE pid={pid:FixedString(12)}',
      'ALTER TABLE profile_aliases DELETE WHERE pid={pid:FixedString(12)}',
      'ALTER TABLE profile_traits DELETE WHERE pid={pid:FixedString(12)}',
    ]

    try {
      const promises = _map(queries, async (query) =>
        clickhouse.command({
          query,
          query_params: {
            pid: id,
          },
        }),
      )

      await Promise.all(promises)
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
      throw new NotFoundException()
    }

    this.projectService.allowedToManage(project, uid)

    const secret = generateRandomString(CAPTCHA_SECRET_KEY_LENGTH)

    // @ts-ignore
    await this.projectService.update({ id: pid }, { captchaSecretKey: secret })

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
      throw new NotFoundException()
    }

    this.projectService.allowedToManage(project, uid)

    await this.projectService.update({ id: pid }, { captchaSecretKey: null })

    await deleteProjectRedis(pid)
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
  @Auth()
  async deletePartially(
    @Param('pid') pid: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @CurrentUserId() uid: string,
  ): Promise<void> {
    this.logger.log({ from, to, pid }, 'DELETE /partially/:id')

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    from = _head(_split(from, 'T'))
    to = _head(_split(to, 'T'))

    if (!isValidDate(from)) {
      throw new BadRequestException("The provided 'from' date is incorrect")
    }

    if (!isValidDate(to)) {
      throw new BadRequestException("The provided 'to' date is incorrect")
    }

    const project = await this.projectService.getFullProject(pid)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToManage(project, uid)

    from = dayjs(from).format('YYYY-MM-DD')
    to = dayjs(to).format('YYYY-MM-DD 23:59:59')

    await this.projectService.removeDataFromClickhouse(pid, from, to)
  }

  @ApiBearerAuth()
  @Post('organisation/:orgId')
  @HttpCode(200)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'body', 'projectId')
  async addProject(
    @Param('orgId') orgId: string,
    @Body() addProjectDTO: ProjectIdDto,
    @CurrentUserId() uid: string,
  ) {
    this.logger.log(
      { uid, orgId, addProjectDTO },
      'POST /project/organisation/:orgId',
    )

    const organisation = await this.organisationService.findOne({
      where: { id: orgId },
      relations: ['members', 'members.user'],
    })

    if (_isEmpty(organisation)) {
      throw new NotFoundException(
        `Organisation with ID ${orgId} does not exist`,
      )
    }

    this.organisationService.validateManageAccess(organisation, uid)

    const project = await this.projectService.getFullProject(
      addProjectDTO.projectId,
    )

    if (_isEmpty(project)) {
      throw new NotFoundException(
        `Project with ID ${addProjectDTO.projectId} does not exist`,
      )
    }

    this.projectService.allowedToManage(project, uid)

    return this.projectService.addProjectToOrganisation(
      organisation.id,
      addProjectDTO.projectId,
    )
  }

  @ApiBearerAuth()
  @Delete('organisation/:orgId/:projectId')
  @HttpCode(204)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'projectId')
  async removeProject(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @CurrentUserId() uid: string,
  ) {
    this.logger.log(
      { uid, orgId, projectId },
      'DELETE /organisation/:orgId/project/:projectId',
    )

    const organisation = await this.organisationService.findOne({
      where: { id: orgId },
      relations: ['members', 'members.user'],
    })

    if (_isEmpty(organisation)) {
      throw new NotFoundException(
        `Organisation with ID ${orgId} does not exist`,
      )
    }

    this.organisationService.validateManageAccess(organisation, uid)

    const project = await this.projectService.getFullProject(projectId)

    if (_isEmpty(project)) {
      throw new NotFoundException(`Project with ID ${projectId} does not exist`)
    }

    this.projectService.allowedToManage(project, uid)

    await this.projectService.removeProjectFromOrganisation(
      organisation.id,
      projectId,
    )
  }

  @Delete('/reset-filters/:pid')
  @ApiResponse({ status: 200 })
  @Auth()
  async resetFilters(
    @Param('pid') pid: string,
    @Query('type') type: string,
    @Query('filters') rawFilters: string,
    @CurrentUserId() uid: string,
  ): Promise<void> {
    this.logger.log({ pid }, 'DELETE /reset-filters/:pid')

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getFullProject(pid)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToManage(project, uid)

    let filters
    try {
      filters = JSON.parse(rawFilters)
    } catch {
      throw new BadRequestException('The provided filters are incorrect')
    }

    await this.projectService.deleteByFilters(pid, type, filters)
  }

  @ApiBearerAuth()
  @Post('/:pid/share')
  @HttpCode(200)
  @Auth()
  @ApiResponse({ status: 200, type: Project })
  async share(
    @Param('pid') pid: string,
    @Body() shareDTO: ShareDTO,
    @CurrentUserId() userId: string,
    @Headers() headers,
    @Ip() requestIp: string,
  ): Promise<Project> {
    this.logger.log({ userId, pid, shareDTO }, 'POST /project/:pid/share')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    await checkRateLimit(ip, 'add-subscriber', 10)
    await checkRateLimit(userId, 'add-subscriber', 10)

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    if (!isValidShareDTO(shareDTO)) {
      throw new BadRequestException('The provided ShareDTO is incorrect')
    }

    const user = await this.userService.findOne({ where: { id: userId } })
    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException(`Project with ID ${pid} does not exist`)
    }

    this.projectService.allowedToManage(project, userId)

    if (!this.userService.isPaidTier(project.admin)) {
      throw new BadRequestException(
        'You must be a paid tier subscriber to use this feature.',
      )
    }

    const invitee = await this.userService.findOne({
      where: { email: shareDTO.email },
      relations: ['sharedProjects'],
    })

    if (!invitee) {
      const existingPending =
        await this.pendingInvitationService.findByEmailAndProject(
          shareDTO.email,
          pid,
        )

      if (existingPending) {
        throw new BadRequestException(
          `An invitation has already been sent to ${shareDTO.email}`,
        )
      }

      try {
        const pendingInvitation = await this.pendingInvitationService.create({
          email: shareDTO.email,
          type: PendingInvitationType.PROJECT_SHARE,
          projectId: pid,
          role: shareDTO.role,
          inviterId: userId,
        })

        const origin = isDevelopment ? headers.origin : PRODUCTION_ORIGIN
        const url = `${origin}/signup/invitation/${pendingInvitation.id}?email=${encodeURIComponent(shareDTO.email)}`

        await this.mailerService.sendEmail(
          shareDTO.email,
          LetterTemplate.ProjectInvitationUnregistered,
          {
            url,
            email: user.email,
            name: project.name,
            role: shareDTO.role,
          },
        )

        const updatedProject = await this.projectService.findOne({
          where: { id: pid },
          relations: ['share', 'share.user'],
        })

        return processProjectUser(updatedProject)
      } catch (reason) {
        console.error(
          `[ERROR] Could not create pending invitation for project (pid: ${project.id}, email: ${shareDTO.email}): ${reason}`,
        )
        throw new BadRequestException(reason)
      }
    }

    if (invitee.id === user.id) {
      throw new BadRequestException('You cannot share with yourself')
    }

    const isSharingWithUser = !_isEmpty(
      _find(project.share, (share) => share.user?.id === invitee.id),
    )

    if (isSharingWithUser) {
      throw new BadRequestException(
        `You're already sharing the project with ${invitee.email}`,
      )
    }

    try {
      const share = new ProjectShare()
      share.role = shareDTO.role
      share.user = invitee
      share.project = project

      await this.projectService.createShare(share)

      // Saving share into project
      project.share.push(share)
      await this.projectService.create(project)

      // Saving share into invitees shared projects
      invitee.sharedProjects.push(share)
      await this.userService.create(invitee)

      // TODO: Implement link expiration
      const actionToken = await this.actionTokensService.createForUser(
        invitee,
        ActionTokenType.PROJECT_SHARE,
        share.id,
      )
      const url = `${isDevelopment ? headers.origin : PRODUCTION_ORIGIN}/share/${actionToken.id}`
      await this.mailerService.sendEmail(
        invitee.email,
        LetterTemplate.ProjectInvitation,
        {
          url,
          email: user.email,
          name: project.name,
          role: share.role,
          expiration: PROJECT_INVITE_EXPIRE,
        },
      )

      const updatedProject = await this.projectService.findOne({
        where: { id: pid },
        relations: ['share', 'share.user'],
      })

      await deleteProjectRedis(pid)
      return processProjectUser(updatedProject)
    } catch (reason) {
      console.error(
        `[ERROR] Could not share project (pid: ${project.id}, invitee ID: ${invitee.id}): ${reason}`,
      )
      throw new BadRequestException(reason)
    }
  }

  @ApiBearerAuth()
  @Put('/share/:shareId')
  @HttpCode(200)
  @Auth()
  @ApiResponse({ status: 200, type: Project })
  async updateShare(
    @Param('shareId') shareId: string,
    @Body() shareDTO: ShareUpdateDTO,
    @CurrentUserId() uid: string,
  ): Promise<ProjectShare> {
    this.logger.log({ uid, shareDTO, shareId }, 'PUT /project/share/:shareId')

    if (!isValidUpdateShareDTO(shareDTO)) {
      throw new BadRequestException('The provided ShareUpdateDTO is incorrect')
    }

    const share = await this.projectService.findOneShare({
      where: { id: shareId },
      relations: [
        'project',
        'project.admin',
        'project.share',
        'project.share.user',
        'project.organisation',
        'project.organisation.members',
        'project.organisation.members.user',
      ],
    })

    if (_isEmpty(share)) {
      throw new NotFoundException(`Share with ID ${shareId} does not exist`)
    }

    this.projectService.allowedToManage(share.project, uid)

    const adminShare = _find(
      share.project.share,
      (_share: ProjectShare) => _share.user?.id === uid,
    )

    if (adminShare?.id === shareId) {
      throw new NotFoundException('You cannot edit your own role')
    }

    const { role } = shareDTO
    await this.projectService.updateShare(shareId, {
      role,
    })

    await deleteProjectRedis(share.project.id)
    return this.projectService.findOneShare({
      where: { id: shareId },
    })
  }

  @ApiBearerAuth()
  @HttpCode(204)
  @Public()
  @ApiResponse({ status: 204, description: 'Empty body' })
  @Get('/share/:id')
  async acceptShare(@Param('id') id: string): Promise<any> {
    this.logger.log({ id }, 'GET /project/share/:id')
    let actionToken

    try {
      actionToken = await this.actionTokensService.find(id)
    } catch {
      throw new BadRequestException('Incorrect token provided')
    }

    if (actionToken.action === ActionTokenType.PROJECT_SHARE) {
      const { newValue: shareId, id: tokenID } = actionToken

      const share = await this.projectService.findOneShare({
        where: { id: shareId },
        relations: ['user'],
      })

      if (_isEmpty(share)) {
        throw new BadRequestException('The provided share ID is not valid')
      }

      if (share.user?.id !== actionToken.user?.id) {
        throw new ForbiddenException('You are not allowed to manage this share')
      }

      share.confirmed = true

      await this.projectService.updateShare(shareId, share)
      await this.actionTokensService.delete(tokenID)
    }
  }

  @Post('transfer')
  @Auth()
  async transferProject(
    @Body() body: TransferProjectBodyDto,
    @CurrentUserId() userId: string,
    @Headers() headers: { origin: string },
    @Ip() requestIp: string,
  ) {
    this.logger.log({ body }, 'POST /project/transfer')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    await checkRateLimit(ip, 'transfer-project', 10)
    await checkRateLimit(userId, 'transfer-project', 10)

    const project = await this.projectService.getOwnProject(
      body.projectId,
      userId,
    )

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    const user = await this.userService.findOne({
      where: { email: body.email },
    })

    if (!user) {
      throw new NotFoundException('User not found.')
    }

    if (user.id === userId) {
      throw new ConflictException('You cannot transfer project to yourself.')
    }

    await this.projectService.transferProject(
      body.projectId,
      project.name,
      user.id,
      user.email,
      headers.origin,
    )
  }

  @Get('transfer')
  async confirmTransferProject(
    @Query() queries: ConfirmTransferProjectQueriesDto,
  ) {
    this.logger.log({ queries }, 'GET /project/transfer')

    const actionToken = await this.actionTokensService.getActionToken(
      queries.token,
    )

    if (
      !actionToken ||
      actionToken.action !== ActionTokenType.TRANSFER_PROJECT
    ) {
      throw new BadRequestException('Invalid token.')
    }

    const project = await this.projectService.findOne({
      where: { id: actionToken.newValue },
      relations: ['admin'],
    })

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    await this.projectService.confirmTransferProject(
      actionToken.newValue,
      actionToken.user.id,
      project.admin.id,
      actionToken.id,
    )
  }

  @Delete('transfer')
  @Auth()
  async cancelTransferProject(
    @Query() queries: CancelTransferProjectQueriesDto,
  ) {
    this.logger.log({ queries }, 'DELETE /project/transfer')

    const actionToken = await this.actionTokensService.getActionToken(
      queries.token,
    )

    if (
      !actionToken ||
      actionToken.action !== ActionTokenType.TRANSFER_PROJECT
    ) {
      throw new BadRequestException('Invalid token.')
    }

    const project = await this.projectService.findOne({
      where: { id: actionToken.newValue },
    })

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    await this.projectService.cancelTransferProject(actionToken.id, project.id)
  }

  @Delete(':projectId/subscribers/:subscriberId')
  @Auth()
  async removeSubscriber(
    @Param() params: RemoveSubscriberParamsDto,
    @CurrentUserId() userId: string,
  ): Promise<void> {
    this.logger.log(
      { params },
      'DELETE /project/:projectId/subscribers/:subscriberId',
    )

    const project = await this.projectService.getFullProject(params.projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToManage(
      project,
      userId,
      "You are not allowed to manage this project's subscribers",
    )

    const subscriber = await this.projectService.getSubscriber(
      params.projectId,
      params.subscriberId,
    )

    if (!subscriber) {
      throw new NotFoundException('Subscriber not found')
    }

    await this.projectService.removeSubscriber(
      params.projectId,
      params.subscriberId,
    )
  }

  @Post(':projectId/subscribers')
  @Auth()
  async addSubscriber(
    @Param() params: AddSubscriberParamsDto,
    @Body() body: AddSubscriberBodyDto,
    @Headers() headers: { origin: string },
    @CurrentUserId() userId: string,
    @Ip() requestIp: string,
  ) {
    this.logger.log({ params, body }, 'POST /project/:projectId/subscribers')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    await checkRateLimit(ip, 'add-subscriber', 10)
    await checkRateLimit(userId, 'add-subscriber', 10)

    const project = await this.projectService.getFullProject(params.projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToManage(
      project,
      userId,
      "You are not allowed to manage this project's subscribers",
    )

    const user = await this.userService.findOne({ where: { id: userId } })

    if (user.email === body.email) {
      throw new BadRequestException('You cannot subscribe to your own project.')
    }

    if (!this.userService.isPaidTier(user)) {
      throw new BadRequestException(
        'You must be a paid tier subscriber to use this feature.',
      )
    }

    const subscriber = await this.projectService.getSubscriberByEmail(
      params.projectId,
      body.email,
    )

    if (subscriber) {
      throw new BadRequestException('Subscriber already exists.')
    }

    return this.projectService.addSubscriber({
      userId,
      projectId: params.projectId,
      projectName: project.name,
      email: body.email,
      reportFrequency: body.reportFrequency,
      origin: isDevelopment ? headers.origin : PRODUCTION_ORIGIN,
    })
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

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    try {
      this.projectService.allowedToView(project, userId, headers['x-password'])
    } catch {
      return false
    }

    return true
  }

  @Get(':projectId/subscribers/invite')
  @HttpCode(HttpStatus.OK)
  async confirmSubscriberInvite(
    @Param() params: ConfirmSubscriberInviteParamsDto,
    @Query() queries: ConfirmSubscriberInviteQueriesDto,
  ): Promise<void> {
    this.logger.log(
      { params, queries },
      'GET /project/:projectId/subscribers/invite',
    )

    const project = await this.projectService.findOne({
      where: { id: params.projectId },
    })

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    const actionToken = await this.actionTokensService.getActionToken(
      queries.token,
    )

    if (
      !actionToken ||
      actionToken.action !== ActionTokenType.ADDING_PROJECT_SUBSCRIBER
    ) {
      throw new BadRequestException('Invalid token.')
    }

    const [projectId, subscriberId] = actionToken.newValue.split(':')
    const subscriber = await this.projectService.getSubscriber(
      projectId,
      subscriberId,
    )

    if (!subscriber) {
      throw new NotFoundException('Subscriber not found.')
    }

    await this.projectService.confirmSubscriber(
      projectId,
      subscriberId,
      actionToken.id,
    )
  }

  @Get(':projectId/subscribers')
  @Auth()
  async getSubscribers(
    @Param() params: GetSubscribersParamsDto,
    @Query() queries: GetSubscribersQueriesDto,
    @CurrentUserId() userId: string,
  ) {
    this.logger.log({ params, queries }, 'GET /project/:projectId/subscribers')

    const project = await this.projectService.getFullProject(params.projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToView(project, userId)

    return this.projectService.getSubscribers(params.projectId, queries)
  }

  @Patch(':projectId/subscribers/:subscriberId')
  @Auth()
  async updateSubscriber(
    @Param() params: UpdateSubscriberParamsDto,
    @Body() body: UpdateSubscriberBodyDto,
    @CurrentUserId() userId: string,
  ) {
    this.logger.log(
      { params, body },
      'PATCH /project/:projectId/subscribers/:subscriberId',
    )

    const project = await this.projectService.getFullProject(params.projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    this.projectService.allowedToManage(
      project,
      userId,
      "You are not allowed to manage this project's subscribers",
    )

    const subscriber = await this.projectService.getSubscriber(
      params.projectId,
      params.subscriberId,
    )

    if (!subscriber) {
      throw new NotFoundException('Subscriber not found')
    }

    return this.projectService.updateSubscriber(
      params.projectId,
      params.subscriberId,
      body,
    )
  }

  @Delete('/:id')
  @HttpCode(204)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'id')
  @ApiResponse({ status: 204, description: 'Empty body' })
  async delete(
    @Param('id') id: string,
    @CurrentUserId() uid: string,
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ): Promise<any> {
    this.logger.log({ uid, id }, 'DELETE /project/:id')

    const ip = getIPFromHeaders(headers) || requestIp || ''

    if (!uid) {
      throw new UnauthorizedException('Please auth first')
    }

    if (!isValidPID(id)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getOwnProject(id, uid)

    if (_isEmpty(project)) {
      throw new NotFoundException(`Project with ID ${id} does not exist`)
    }

    const queries = [
      'ALTER TABLE events DELETE WHERE pid={pid:FixedString(12)}',
      'ALTER TABLE error_statuses DELETE WHERE pid={pid:FixedString(12)}',
      'ALTER TABLE profile_aliases DELETE WHERE pid={pid:FixedString(12)}',
      'ALTER TABLE profile_traits DELETE WHERE pid={pid:FixedString(12)}',
    ]

    try {
      const promises = _map(queries, async (query) =>
        clickhouse.command({
          query,
          query_params: {
            pid: id,
          },
        }),
      )

      await Promise.all(promises)

      await deleteProjectRedis(id)
    } catch (reason) {
      this.logger.error(reason)
      return 'Error while deleting your project'
    }

    try {
      await this.projectService.deleteMultipleShare({ project: { id } })
      await this.projectService.delete(id)
    } catch (reason) {
      this.logger.error(reason)
      return 'Error while deleting your project'
    }

    await trackCustom(ip, headers['user-agent'], {
      ev: 'PROJECT_DELETED',
    })

    return 'Project deleted successfully'
  }

  // Used to unsubscribe from email reports for 3rd party users (i.e. project-subscriber.entity.ts)
  @Get('/unsubscribe/:token')
  @Public()
  @ApiResponse({ status: 204 })
  async unsubscribeFromEmailReports(
    @Param('token') token: string,
  ): Promise<void> {
    this.logger.log({ token }, 'GET /project/unsubscribe/:token')

    let subscriberId

    try {
      subscriberId = this.projectService.decryptUnsubscribeKey(token)
    } catch {
      throw new NotFoundException('Unsubscribe token is invalid')
    }

    const subscriber = await this.projectService.getSubscriberById(subscriberId)

    if (!subscriber) {
      throw new NotFoundException('Unsubscribe token is invalid')
    }

    await this.projectService.removeSubscriberById(subscriberId)
  }

  @ApiBearerAuth()
  @Patch('/:id/organisation')
  @HttpCode(204)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'id')
  async updateOrganisation(
    @Param('id') id: string,
    @Body() body: ProjectOrganisationDto,
    @CurrentUserId() uid: string,
  ) {
    this.logger.log({ body }, 'PATCH /project/:id/organisation')

    if (!uid) {
      throw new UnauthorizedException('Please auth first')
    }

    const project = await this.projectService.getFullProject(id)

    if (_isEmpty(project)) {
      throw new NotFoundException()
    }

    this.projectService.allowedToManage(project, uid)

    if (body.organisationId) {
      const canManage = await this.organisationService.canManageOrganisation(
        body.organisationId,
        uid,
      )

      if (!canManage) {
        throw new ForbiddenException(
          'You do not have permission to manage this organisation',
        )
      }
    }

    await this.projectService.update({ id }, {
      organisation: { id: body.organisationId || null },
    } as Project)
  }

  @ApiBearerAuth()
  @Put('/:id')
  @HttpCode(200)
  @Auth(true)
  @ApiKeyAccess('projects:write', 'params', 'id')
  @ApiResponse({ status: 200, type: Project })
  async update(
    @Param('id') id: string,
    @Body() projectDTO: UpdateProjectDto,
    @CurrentUserId() uid: string,
  ): Promise<any> {
    this.logger.log(
      { ..._omit(projectDTO, ['password']), uid, id },
      'PUT /project/:id',
    )

    if (!uid) {
      throw new UnauthorizedException('Please auth first')
    }

    this.projectService.validateProject(projectDTO)
    const project = await this.projectService.getFullProject(id)

    if (_isEmpty(project)) {
      throw new NotFoundException()
    }

    this.projectService.allowedToManage(project, uid)

    const { trackingSettings } = projectDTO
    if (trackingSettings !== undefined) {
      if (!isValidTrackingSettings(trackingSettings)) {
        throw new BadRequestException('Invalid tracking settings')
      }
      if (
        trackingSettings.sessionReplay &&
        !this.canTrackSessionReplay(project)
      ) {
        throw new ForbiddenException(
          'Session replay is unavailable for this project',
        )
      }
    }

    if (_isBoolean(projectDTO.public)) {
      project.public = projectDTO.public
    }

    if (_isBoolean(projectDTO.active)) {
      project.active = projectDTO.active
    }

    if (_isBoolean(projectDTO.isArchived)) {
      project.isArchived = projectDTO.isArchived
    }

    if (projectDTO.origins !== undefined) {
      if (
        Array.isArray(projectDTO.origins) &&
        projectDTO.origins.length > ORIGINS_ITEMS_MAXIMUM
      ) {
        throw new BadRequestException('origins is too large')
      }

      project.origins =
        Array.isArray(projectDTO.origins) && projectDTO.origins.length > 0
          ? (_map(projectDTO.origins, _trim) as string[])
          : []
    }

    if (projectDTO.ipBlacklist !== undefined) {
      project.ipBlacklist =
        Array.isArray(projectDTO.ipBlacklist) &&
        projectDTO.ipBlacklist.length > 0
          ? (_map(
              projectDTO.ipBlacklist.slice(0, BLACKLIST_ITEMS_MAXIMUM),
              _trim,
            ) as string[])
          : null
    }

    if (projectDTO.ipWhitelist !== undefined) {
      project.ipWhitelist =
        Array.isArray(projectDTO.ipWhitelist) &&
        projectDTO.ipWhitelist.length > 0
          ? (_map(
              projectDTO.ipWhitelist.slice(0, BLACKLIST_ITEMS_MAXIMUM),
              _trim,
            ) as string[])
          : null
    }

    if (projectDTO.countryBlacklist !== undefined) {
      project.countryBlacklist =
        projectDTO.countryBlacklist &&
        Array.isArray(projectDTO.countryBlacklist)
          ? (_map(projectDTO.countryBlacklist, _trim) as string[])
          : null
    }

    if (projectDTO.botsProtectionLevel) {
      project.botsProtectionLevel = projectDTO.botsProtectionLevel
    }

    if (projectDTO.captchaDifficulty !== undefined) {
      project.captchaDifficulty = projectDTO.captchaDifficulty
    }

    if (projectDTO.captchaDifficultyMode !== undefined) {
      project.captchaDifficultyMode =
        projectDTO.captchaDifficultyMode as Project['captchaDifficultyMode']
    }

    if (projectDTO.sessionReplayRetentionDays !== undefined) {
      const maxRetention = getSessionReplayRetentionEntitlement(project.admin)
      if (projectDTO.sessionReplayRetentionDays > maxRetention) {
        throw new ForbiddenException(
          'Your plan does not include this session replay retention period',
        )
      }

      project.sessionReplayRetentionDays = projectDTO.sessionReplayRetentionDays
    }

    if (projectDTO.name) {
      project.name = _trim(projectDTO.name)
    }

    if (_isBoolean(projectDTO.isPasswordProtected)) {
      if (projectDTO.isPasswordProtected) {
        if (projectDTO.password) {
          project.isPasswordProtected = true
          project.passwordHash = await hash(projectDTO.password, 10)
        }
      } else {
        project.isPasswordProtected = false
        project.passwordHash = null
      }
    }

    if (projectDTO.websiteUrl !== undefined) {
      project.websiteUrl = projectDTO.websiteUrl
        ? _trim(projectDTO.websiteUrl)
        : null
    }

    if (projectDTO.brandKeywords !== undefined) {
      const trimmed = Array.isArray(projectDTO.brandKeywords)
        ? projectDTO.brandKeywords.map((k) => _trim(k)).filter(Boolean)
        : []

      project.brandKeywords =
        trimmed.length > 0 ? JSON.stringify(trimmed) : null
    }

    const hasProjectChanges =
      trackingSettings === undefined || Object.keys(projectDTO).length > 1
    const changes = hasProjectChanges
      ? _omit(project, ['share', 'admin', 'trackingSettings'])
      : {}
    await this.projectService.update({ id }, changes, trackingSettings)

    await deleteProjectRedis(id)

    const result = _omit(project, ['admin', 'passwordHash', 'share']) as any
    result.brandKeywords = parseBrandKeywords(result.brandKeywords)
    result.trackingSettings = {
      ...readTrackingSettings(
        project.trackingSettings,
        this.canTrackSessionReplay(project),
      ),
      ...trackingSettings,
    }

    return result
  }

  // The routes related to sharing projects feature
  @ApiBearerAuth()
  @Delete('/:pid/:shareId')
  @HttpCode(204)
  @Auth()
  @ApiResponse({ status: 204, description: 'Empty body' })
  async deleteShare(
    @Param('pid') pid: string,
    @Param('shareId') shareId: string,
    @CurrentUserId() uid: string,
  ): Promise<any> {
    this.logger.log({ uid, pid, shareId }, 'DELETE /project/:pid/:shareId')

    if (!isValidPID(pid)) {
      throw new BadRequestException(
        'The provided Project ID (pid) is incorrect',
      )
    }

    const project = await this.projectService.getFullProject(pid)

    if (_isEmpty(project)) {
      throw new NotFoundException(`Project with ID ${pid} does not exist`)
    }

    this.projectService.allowedToManage(project, uid)

    const share = _find(project.share, (s) => s.id === shareId)

    if (!share) {
      throw new NotFoundException(
        `Share with ID ${shareId} does not exist on project ${pid}`,
      )
    }

    await deleteProjectRedis(pid)
    await this.projectService.deleteShare(shareId)
  }

  @ApiBearerAuth()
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

    const project = await this.projectService.getFullProject(id, ['funnels'])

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

    const [analyticsPIDs, errorPIDs, captchaPIDs, sessionReplayPIDs] =
      await Promise.all([
        this.projectService.getPIDsWhereAnalyticsDataExists([id]),
        this.projectService.getPIDsWhereErrorsDataExists([id]),
        this.projectService.getPIDsWhereCaptchaDataExists([id]),
        this.projectService.getPIDsWhereSessionReplayDataExists([id]),
      ])

    const [
      isDataExists,
      isErrorDataExists,
      isCaptchaDataExists,
      isReplayDataExists,
    ] = [analyticsPIDs, errorPIDs, captchaPIDs, sessionReplayPIDs].map(
      (pids) => !_isEmpty(pids),
    )

    let role
    let isAccessConfirmed = true

    if (userId) {
      const userShare = project.share?.find(
        (share) => share.user?.id === userId,
      )
      const organisationMembership = project.organisation?.members?.find(
        (member) => member.user?.id === userId,
      )

      if (project.admin?.id === userId) {
        role = 'owner'
      } else if (userShare) {
        role = userShare.role
        isAccessConfirmed = userShare.confirmed
      } else if (organisationMembership) {
        role = organisationMembership.role
        isAccessConfirmed = organisationMembership.confirmed
      }
    }

    const isManagerRole = role === 'owner' || role === 'admin'
    const isViewerRole = role === 'viewer'
    const canViewTrackingSettings = isManagerRole && isAccessConfirmed
    const canTrackSessionReplay =
      canViewTrackingSettings && this.canTrackSessionReplay(project)

    return {
      ..._omit(project, [
        'admin',
        'passwordHash',
        'trackingSettings',
        'organisation',
        'gscAccessTokenEnc',
        'gscRefreshTokenEnc',
        'gscTokenExpiry',
        'gscScope',
        'gscAccountEmail',
        !isManagerRole && !isViewerRole && 'share',
        !isManagerRole && 'captchaSecretKey',
      ]),
      brandKeywords: parseBrandKeywords(project.brandKeywords),
      ...(canViewTrackingSettings && {
        trackingSettings: readTrackingSettings(
          project.trackingSettings,
          canTrackSessionReplay,
        ),
        canTrackSessionReplay,
      }),
      isAccessConfirmed,
      isLocked: !!project.admin?.dashboardBlockReason,
      featureAccess: this.projectService.getProjectFeatureAccess(project),
      isDataExists,
      isErrorDataExists,
      isCaptchaDataExists,
      isReplayDataExists,
      organisationId: project.organisation?.id,
      role,
    }
  }

  private canTrackSessionReplay(project: Project) {
    return (
      this.replayStorage.isConfigured() &&
      this.projectService.projectOwnerHasFeature(
        project,
        PlanFeatureCode.replays,
      )
    )
  }

  @Public()
  @Get(':id/tracker-config')
  @Header('Cache-Control', 'no-store')
  async getTrackerConfig(@Param('id') id: string) {
    if (!isValidPID(id)) {
      throw new NotFoundException()
    }

    const project = await this.projectService.findOne({
      where: { id, active: true, isArchived: false },
      select: {
        id: true,
        trackingSettings: true,
        admin: { id: true, planType: true, planCode: true },
      },
      relations: { admin: true },
    })
    if (!project) {
      throw new NotFoundException()
    }

    return readTrackingSettings(
      project.trackingSettings,
      this.canTrackSessionReplay(project),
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

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    return this.projectsViewsRepository.findProjectView(
      params.projectId,
      params.viewId,
    )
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
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ) {
    const ip = getIPFromHeaders(headers) || requestIp || ''

    const project = await this.projectService.getFullProject(params.projectId)

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    const user = await this.userService.findOne({ where: { id: userId } })

    if (!user) {
      throw new NotFoundException('User not found.')
    }

    this.projectService.allowedToManage(project, userId)

    const createdProjectView =
      await this.projectsViewsRepository.createProjectView(params.projectId, {
        type: body.type,
        customEvents: body.customEvents,
        name: body.name,
        filters: JSON.stringify(
          this.projectService.filterUnsupportedColumns(body.filters),
          null,
          2,
        ),
      })

    await trackCustom(ip, headers['user-agent'], {
      ev: 'SEGMENT_CREATED',
      meta: {
        type: body.type,
        filters: !_isEmpty(body.filters),
        customEvents: !_isEmpty(body.customEvents),
      },
    })

    return _omit(createdProjectView, ['project'])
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

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    this.projectService.allowedToView(project, userId, headers['x-password'])

    return this.projectsViewsRepository.findViews(params.projectId)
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
    const project = await this.projectService.getFullProject(params.projectId)

    if (!project) {
      throw new NotFoundException('Project not found.')
    }

    const user = await this.userService.findOne({ where: { id: userId } })

    if (!user) {
      throw new NotFoundException('User not found.')
    }

    this.projectService.allowedToManage(project, userId)

    const view = await this.projectsViewsRepository.findProjectView(
      params.projectId,
      params.viewId,
    )

    if (!view) {
      throw new NotFoundException('View not found.')
    }

    await this.projectsViewsRepository.updateProjectView(params.viewId, {
      name: body.name,
      customEvents: body.customEvents,
      filters: JSON.stringify(
        this.projectService.filterUnsupportedColumns(body.filters),
        null,
        2,
      ),
    })

    return this.projectsViewsRepository.findView(params.viewId)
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
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ) {
    const ip = getIPFromHeaders(headers) || requestIp || ''

    const project = await this.projectService.getFullProject(params.projectId)

    if (!project) {
      throw new NotFoundException('Project not found')
    }

    const user = await this.userService.findOne({ where: { id: userId } })

    if (!user) {
      throw new NotFoundException('User not found')
    }

    this.projectService.allowedToManage(project, userId)

    const view = await this.projectsViewsRepository.findProjectView(
      params.projectId,
      params.viewId,
    )

    if (!view) {
      throw new NotFoundException('View not found.')
    }

    await this.projectsViewsRepository.deleteProjectView(params.viewId)

    await trackCustom(ip, headers['user-agent'], {
      ev: 'SEGMENT_DELETED',
    })
  }
}
