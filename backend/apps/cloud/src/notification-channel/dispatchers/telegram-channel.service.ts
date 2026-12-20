import {
  forwardRef,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common'
import { TelegramService } from '../../integrations/telegram/telegram.service'
import {
  NotificationChannel,
  NotificationChannelType,
} from '../entity/notification-channel.entity'
import { NotificationChannelService } from '../notification-channel.service'
import { ChannelDispatcher, RenderedAlertMessage } from './types'

@Injectable()
export class TelegramChannelService implements ChannelDispatcher {
  readonly type = NotificationChannelType.TELEGRAM

  private readonly logger = new Logger(TelegramChannelService.name)

  constructor(
    private readonly channelService: NotificationChannelService,
    @Optional()
    @Inject(forwardRef(() => TelegramService))
    private readonly telegramService?: TelegramService,
  ) {}

  async send(
    channel: NotificationChannel,
    message: RenderedAlertMessage,
  ): Promise<void> {
    await this.channelService.refreshTelegramVerification([channel])
    const cfg = channel.config as { chatId?: string }
    if (!channel.isVerified || !cfg?.chatId) {
      throw new Error(
        'Verify the Telegram channel before sending notifications.',
      )
    }
    if (!this.telegramService) throw new Error('Telegram is not configured.')
    try {
      await this.telegramService.addMessage(
        cfg.chatId,
        message.telegramBody || message.body,
        {
          parse_mode: 'Markdown',
          // @ts-expect-error untyped option
          disable_web_page_preview: true,
        },
      )
    } catch (reason) {
      this.logger.error(`Failed to queue Telegram alert: ${reason}`)
    }
  }
}
