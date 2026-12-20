import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { EntityManager, FindOptionsWhere, In, Repository } from 'typeorm'
import { randomBytes } from 'crypto'
import { isDeepStrictEqual } from 'util'

import {
  NotificationChannel,
  NotificationChannelType,
  NotificationChannelConfig,
} from './entity/notification-channel.entity'
import { ProjectService } from '../project/project.service'
import { OrganisationService } from '../organisation/organisation.service'
import { Organisation } from '../organisation/entity/organisation.entity'
import { Project } from '../project/entity/project.entity'
import { User } from '../user/entities/user.entity'
import { consumeTelegramChannelCode } from '../integrations/telegram/telegram-channel-code'
import {
  CreateChannelDTO,
  UpdateChannelDTO,
} from './dto/notification-channel.dto'
import { WebhookChannelService } from './dispatchers/webhook-channel.service'

const MAX_CHANNELS_PER_SCOPE = 50
const MAX_EMAIL_LENGTH = 254
const MAX_EMAIL_LOCAL_PART_LENGTH = 64
const WEB_PUSH_ALLOWED_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
])
const WEB_PUSH_ALLOWED_SUFFIX_HOSTS = ['notify.windows.com']

const hasWhitespace = (value: string) => {
  for (const char of value) {
    if (char.trim() === '') return true
  }
  return false
}

const isValidEmailAddress = (address: string) => {
  if (!address || address.length > MAX_EMAIL_LENGTH || hasWhitespace(address)) {
    return false
  }

  const atIndex = address.indexOf('@')
  if (atIndex <= 0 || atIndex !== address.lastIndexOf('@')) return false
  if (atIndex > MAX_EMAIL_LOCAL_PART_LENGTH) return false

  const domain = address.slice(atIndex + 1)
  const dotIndex = domain.indexOf('.')
  return dotIndex > 0 && dotIndex < domain.length - 1
}

const isValidHttpsUrl = (url: string, allowedHostSuffix: string[] = []) => {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return false
    if (allowedHostSuffix.length === 0) return true
    const host = u.hostname.toLowerCase()
    return allowedHostSuffix.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    )
  } catch {
    return false
  }
}

const isAllowedWebPushEndpoint = (endpoint: string) => {
  if (!isValidHttpsUrl(endpoint)) return false

  const host = new URL(endpoint).hostname.toLowerCase()
  return (
    WEB_PUSH_ALLOWED_EXACT_HOSTS.has(host) ||
    WEB_PUSH_ALLOWED_SUFFIX_HOSTS.some((suffix) => host.endsWith(`.${suffix}`))
  )
}

const hasTelegramCodeProof = (config: NotificationChannelConfig) =>
  'verifiedByBot' in config && config.verifiedByBot === true

const applyConfig = (
  channel: Partial<NotificationChannel>,
  config: NotificationChannelConfig,
) => {
  channel.config = config
  channel.disabledReason = null
  channel.isVerified =
    channel.type === NotificationChannelType.SLACK ||
    channel.type === NotificationChannelType.DISCORD ||
    channel.type === NotificationChannelType.WEBPUSH ||
    (channel.type === NotificationChannelType.TELEGRAM &&
      hasTelegramCodeProof(config))
  channel.verificationToken =
    channel.type === NotificationChannelType.EMAIL ||
    channel.type === NotificationChannelType.WEBHOOK
      ? randomBytes(24).toString('hex')
      : null
}

@Injectable()
export class NotificationChannelService {
  constructor(
    @InjectRepository(NotificationChannel)
    private readonly channelRepository: Repository<NotificationChannel>,
    private readonly projectService: ProjectService,
    private readonly organisationService: OrganisationService,
  ) {}

  // --- Scope helpers --------------------------------------------------------

  private async findChannels(where: FindOptionsWhere<NotificationChannel>) {
    const channels = await this.channelRepository.find({
      where,
      loadRelationIds: {
        relations: ['user', 'organisation', 'project'],
        disableMixedMap: true,
      },
    })
    await this.refreshTelegramVerification(channels)
    return channels
  }

  async refreshTelegramVerification(channels: NotificationChannel[]) {
    const legacy = channels.filter(
      (channel) =>
        channel.type === NotificationChannelType.TELEGRAM &&
        channel.isVerified &&
        !hasTelegramCodeProof(channel.config),
    )
    if (!legacy.length) return

    // Older channels were auto-verified. Only an exact, confirmed account link proves ownership.
    const confirmed = await this.channelRepository.find({
      where: {
        id: In(legacy.map((channel) => channel.id)),
        type: NotificationChannelType.TELEGRAM,
        isVerified: true,
        user: { isTelegramChatIdConfirmed: true },
      },
      relations: { user: true },
      select: { id: true, user: { telegramChatId: true } },
    })
    const chatIds = new Map(
      confirmed.map((c) => [c.id, c.user?.telegramChatId]),
    )
    for (const channel of legacy) {
      const chatId = chatIds.get(channel.id)
      channel.isVerified =
        !!chatId &&
        'chatId' in channel.config &&
        channel.config.chatId === chatId
    }
  }

  /** All channel ids manageable by the caller across user/orgs/projects. */
  async getVisibleChannels(userId: string): Promise<NotificationChannel[]> {
    const [userOwned, projectChannels, orgChannels] = await Promise.all([
      this.findChannels({ user: { id: userId } }),
      this.getChannelsForManagedProjects(userId),
      this.getOrgChannelsForManagedOrganisations(userId),
    ])

    const map = new Map<string, NotificationChannel>()
    for (const c of [...userOwned, ...projectChannels, ...orgChannels]) {
      map.set(c.id, c)
    }
    return Array.from(map.values())
  }

  private async getChannelsForManagedProjects(userId: string) {
    const pids = await this.projectService.getProjectIdsManageableByUser(userId)
    if (pids.length === 0) return []
    return this.findChannels({ project: { id: In(pids) } })
  }

  private async getOrgChannelsForManagedOrganisations(userId: string) {
    const orgIds =
      await this.organisationService.getManagedOrganisationIds(userId)
    if (orgIds.length === 0) return []
    return this.findChannels({ organisation: { id: In(orgIds) } })
  }

  /** Channels manageable and usable on a given project. */
  async getChannelsForProject(
    projectId: string,
    userId: string,
  ): Promise<NotificationChannel[]> {
    const project = await this.projectService.getFullProject(projectId)
    if (!project) throw new NotFoundException('Project not found')
    this.projectService.allowedToManage(project, userId)

    const candidates: NotificationChannel[] = []

    const projectChannels = await this.findChannels({
      project: { id: projectId },
    })
    candidates.push(...projectChannels)

    if (project.admin?.id) {
      const ownerChannels = await this.findChannels({
        user: { id: project.admin.id },
      })
      candidates.push(...ownerChannels)
    }

    if (project.organisation?.id) {
      const orgChannels = await this.findChannels({
        organisation: { id: project.organisation.id },
      })
      candidates.push(...orgChannels)
    }

    const map = new Map<string, NotificationChannel>()
    for (const c of candidates) map.set(c.id, c)
    return Array.from(map.values())
  }

  /** Channels owned by an organisation, accessible by organisation managers. */
  async getChannelsForOrganisation(
    organisationId: string,
    userId: string,
  ): Promise<NotificationChannel[]> {
    if (
      !(await this.organisationService.canManageOrganisation(
        organisationId,
        userId,
      ))
    ) {
      throw new ForbiddenException(
        'You are not allowed to manage this organisation',
      )
    }
    return this.findChannels({ organisation: { id: organisationId } })
  }

  /** Validate channel ids the user wants to attach to a project alert. */
  async validateChannelsForProject(
    channelIds: string[],
    projectId: string,
    userId: string,
  ): Promise<NotificationChannel[]> {
    if (channelIds.length === 0) return []
    const allowed = await this.getChannelsForProject(projectId, userId)
    const allowedIds = new Set(allowed.map((c) => c.id))
    const missing = channelIds.filter((id) => !allowedIds.has(id))
    if (missing.length > 0) {
      throw new ForbiddenException(
        `One or more channels are not accessible for this project: ${missing.join(', ')}`,
      )
    }
    return allowed.filter((c) => channelIds.includes(c.id))
  }

  // --- CRUD -----------------------------------------------------------------

  async findById(id: string) {
    return this.channelRepository.findOne({
      where: { id },
      relations: { user: true, organisation: true, project: true },
    })
  }

  async ensureCallerCanManage(channel: NotificationChannel, userId: string) {
    if (channel.user) {
      if (channel.user.id !== userId) {
        throw new ForbiddenException('Not allowed to manage this channel')
      }
      return
    }
    if (channel.organisation) {
      if (
        !(await this.organisationService.canManageOrganisation(
          channel.organisation.id,
          userId,
        ))
      ) {
        throw new ForbiddenException('Not allowed to manage this channel')
      }
      return
    }
    if (channel.project) {
      const project = await this.projectService.getFullProject(
        channel.project.id,
      )
      if (!project) throw new NotFoundException('Project not found')
      this.projectService.allowedToManage(project, userId)
      return
    }
    throw new ForbiddenException('Channel has no scope')
  }

  async create(
    dto: CreateChannelDTO,
    userId: string,
  ): Promise<NotificationChannel> {
    const scopes = [
      dto.organisationId ? 1 : 0,
      dto.projectId ? 1 : 0,
      dto.userScoped ? 1 : 0,
    ]
    const scopeCount = scopes.reduce((a, b) => a + b, 0)
    if (scopeCount > 1) {
      throw new BadRequestException(
        'Specify exactly one scope (user / organisation / project)',
      )
    }
    // Default to user-scoped when nothing supplied.
    const scope = dto.projectId
      ? 'project'
      : dto.organisationId
        ? 'organisation'
        : 'user'

    const partial: Partial<NotificationChannel> = {
      name: dto.name,
      type: dto.type,
    }

    if (scope === 'user') {
      partial.user = { id: userId } as any
    } else if (scope === 'organisation') {
      const canManage = await this.organisationService.canManageOrganisation(
        dto.organisationId!,
        userId,
      )
      if (!canManage) {
        throw new ForbiddenException(
          'You are not allowed to create channels for this organisation',
        )
      }
      partial.organisation = { id: dto.organisationId! } as any
    } else {
      const project = await this.projectService.getFullProject(dto.projectId!)
      if (!project) throw new NotFoundException('Project not found')
      this.projectService.allowedToManage(
        project,
        userId,
        'You are not allowed to create channels for this project',
      )
      partial.project = { id: dto.projectId! } as any
    }

    applyConfig(partial, await this.normaliseConfig(dto.type, dto.config || {}))

    return this.saveWithinScopeLimit(
      scope,
      {
        userId: scope === 'user' ? userId : undefined,
        organisationId:
          scope === 'organisation' ? dto.organisationId : undefined,
        projectId: scope === 'project' ? dto.projectId : undefined,
      },
      partial,
    )
  }

  private getScopeWhere(
    scope: 'user' | 'organisation' | 'project',
    ids: { userId?: string; organisationId?: string; projectId?: string },
  ) {
    return scope === 'user'
      ? { user: { id: ids.userId! } }
      : scope === 'organisation'
        ? { organisation: { id: ids.organisationId! } }
        : { project: { id: ids.projectId! } }
  }

  private async saveWithinScopeLimit(
    scope: 'user' | 'organisation' | 'project',
    ids: { userId?: string; organisationId?: string; projectId?: string },
    partial: Partial<NotificationChannel>,
  ) {
    return this.channelRepository.manager.transaction(async (manager) => {
      await this.lockScopeParent(manager, scope, ids)

      const channelRepository = manager.getRepository(NotificationChannel)
      const count = await channelRepository.count({
        where: this.getScopeWhere(scope, ids),
      })
      if (count >= MAX_CHANNELS_PER_SCOPE) {
        throw new ForbiddenException(
          `Maximum number of notification channels (${MAX_CHANNELS_PER_SCOPE}) reached for this scope.`,
        )
      }

      return channelRepository.save(channelRepository.create(partial))
    })
  }

  private async lockScopeParent(
    manager: EntityManager,
    scope: 'user' | 'organisation' | 'project',
    ids: { userId?: string; organisationId?: string; projectId?: string },
  ) {
    const lock = { mode: 'pessimistic_write' as const }
    const parent =
      scope === 'user'
        ? await manager.findOne(User, {
            where: { id: ids.userId! },
            lock,
          })
        : scope === 'organisation'
          ? await manager.findOne(Organisation, {
              where: { id: ids.organisationId! },
              lock,
            })
          : await manager.findOne(Project, {
              where: { id: ids.projectId! },
              lock,
            })

    if (!parent) throw new NotFoundException('Scope not found')
  }

  private async normaliseConfig(
    type: NotificationChannelType,
    raw: Record<string, unknown>,
  ): Promise<NotificationChannelConfig> {
    switch (type) {
      case NotificationChannelType.EMAIL: {
        const address = String(raw.address || '')
          .trim()
          .toLowerCase()
        if (!isValidEmailAddress(address)) {
          throw new BadRequestException('Invalid email address')
        }
        return { address, unsubscribed: false }
      }
      case NotificationChannelType.TELEGRAM: {
        const chatId = await consumeTelegramChannelCode(raw.code)
        if (!chatId) {
          throw new BadRequestException(
            'Send /connect to @swetrixbot in a private chat and enter a valid one-time code.',
          )
        }
        return { chatId, verifiedByBot: true }
      }
      case NotificationChannelType.SLACK: {
        const url = String(raw.url || '').trim()
        if (!isValidHttpsUrl(url, ['hooks.slack.com'])) {
          throw new BadRequestException('Invalid Slack webhook URL')
        }
        return { url }
      }
      case NotificationChannelType.DISCORD: {
        const url = String(raw.url || '').trim()
        if (!isValidHttpsUrl(url, ['discord.com', 'discordapp.com'])) {
          throw new BadRequestException('Invalid Discord webhook URL')
        }
        return { url }
      }
      case NotificationChannelType.WEBHOOK: {
        const url = String(raw.url || '').trim()
        if (!WebhookChannelService.validateUrl(url)) {
          throw new BadRequestException('Invalid webhook URL')
        }
        return {
          url,
          secret: raw.secret ? String(raw.secret) : null,
        }
      }
      case NotificationChannelType.WEBPUSH: {
        const endpoint = String(raw.endpoint || '').trim()
        const keys = raw.keys as { p256dh?: string; auth?: string }
        if (
          !endpoint ||
          !isAllowedWebPushEndpoint(endpoint) ||
          !keys?.p256dh ||
          !keys?.auth
        ) {
          throw new BadRequestException('Invalid web push subscription')
        }
        return {
          endpoint,
          keys: { p256dh: keys.p256dh, auth: keys.auth },
          userAgent: raw.userAgent ? String(raw.userAgent) : null,
        }
      }
      default:
        throw new BadRequestException(`Unsupported channel type: ${type}`)
    }
  }

  async update(
    id: string,
    dto: UpdateChannelDTO,
    userId: string,
  ): Promise<NotificationChannel> {
    const channel = await this.findById(id)
    if (!channel) throw new NotFoundException('Channel not found')
    await this.ensureCallerCanManage(channel, userId)

    if (dto.name) channel.name = dto.name
    if (dto.config) {
      const config =
        channel.type === NotificationChannelType.WEBHOOK &&
        !Object.prototype.hasOwnProperty.call(dto.config, 'secret')
          ? {
              ...dto.config,
              secret:
                (channel.config as { secret?: string | null }).secret ?? null,
            }
          : dto.config

      const normalizedConfig = await this.normaliseConfig(channel.type, config)

      if (
        channel.type === NotificationChannelType.TELEGRAM ||
        !isDeepStrictEqual(normalizedConfig, channel.config)
      ) {
        applyConfig(channel, normalizedConfig)
      }
    }
    const updated = await this.channelRepository.save(channel)
    await this.refreshTelegramVerification([updated])
    return updated
  }

  async delete(id: string, userId: string): Promise<void> {
    const channel = await this.findById(id)
    if (!channel) throw new NotFoundException('Channel not found')
    await this.ensureCallerCanManage(channel, userId)
    await this.channelRepository.delete(id)
  }

  async markVerified(id: string) {
    await this.channelRepository.update(id, {
      isVerified: true,
      disabledReason: null,
      verificationToken: null,
    })
  }

  async findByVerificationToken(token: string) {
    if (!token || token.trim() === '') return null

    return this.channelRepository.findOne({
      where: { verificationToken: token },
    })
  }

  async setEmailUnsubscribed(id: string, unsubscribed: boolean) {
    const channel = await this.findById(id)
    if (!channel || channel.type !== NotificationChannelType.EMAIL) return
    const cfg = channel.config as { address: string; unsubscribed?: boolean }
    channel.config = { ...cfg, unsubscribed }
    await this.channelRepository.save(channel)
  }

  /** Used by Telegram bot start scene to upsert a channel after linking. */
  async upsertTelegramChannel(userId: string, chatId: string) {
    const channels = await this.channelRepository.find({
      where: {
        type: NotificationChannelType.TELEGRAM,
        user: { id: userId },
      },
    })
    const existing = channels.find(
      ({ config }) => 'chatId' in config && config.chatId === chatId,
    )
    if (existing) {
      existing.isVerified = true
      existing.disabledReason = null
      return this.channelRepository.save(existing)
    }
    return this.saveWithinScopeLimit(
      'user',
      { userId },
      {
        name: 'Telegram',
        type: NotificationChannelType.TELEGRAM,
        config: { chatId },
        isVerified: true,
        user: { id: userId } as User,
      },
    )
  }

  async deleteTelegramChannelsByChatId(chatId: string, userId: string) {
    await this.channelRepository
      .createQueryBuilder()
      .delete()
      .where('type = :type', { type: NotificationChannelType.TELEGRAM })
      .andWhere("JSON_UNQUOTE(JSON_EXTRACT(config, '$.chatId')) = :chatId", {
        chatId,
      })
      .andWhere('userId = :userId', { userId })
      .execute()
  }
}
