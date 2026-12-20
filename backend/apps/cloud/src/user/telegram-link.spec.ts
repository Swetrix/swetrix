jest.mock('../common/constants', () => ({ redis: {} }))
jest.mock('../common/analytics', () => ({}))
jest.mock('../common/utils', () => ({}))
jest.mock('../organisation/organisation.service', () => ({}))
jest.mock('../project/project.service', () => ({}))
jest.mock('../integrations/telegram/telegram.service', () => ({}))
jest.mock('../auth/auth.service', () => ({}))
jest.mock('../mailer/mailer.service', () => ({}))

import { UserController } from './user.controller'
import { UserService } from './user.service'
import { UpdateUserProfileDTO } from './dto/update-user.dto'

it('resets confirmation in the same write as a new chat ID', async () => {
  const user = {
    id: 'owner',
    telegramChatId: '123',
    isTelegramChatIdConfirmed: true,
  }
  const update = jest.fn()
  const addMessage = jest.fn()
  const controller: UserController = Object.assign(
    Object.create(UserController.prototype),
    {
      logger: { log: jest.fn() },
      userService: {
        findOne: async ({ where }) => (where.id === user.id ? user : null),
        update,
        omitSensitiveData: jest.fn(),
      },
      telegramService: { addMessage },
    },
  )

  await controller.updateCurrentUser(
    { telegramChatId: '456', timezone: 'UTC' } as UpdateUserProfileDTO,
    user.id,
    undefined,
  )
  expect(update.mock.calls).toEqual([
    [user.id, { telegramChatId: '456', isTelegramChatIdConfirmed: false }],
    [user.id, { timezone: 'UTC' }],
  ])
  expect(addMessage).toHaveBeenCalledWith(
    '456',
    expect.any(String),
    expect.anything(),
  )
})

it('excludes pending account links from bot lookups', async () => {
  const findOne = jest.fn()
  const service: UserService = Object.assign(
    Object.create(UserService.prototype),
    {
      usersRepository: { findOne },
    },
  )
  await service.getUserByTelegramId(123)
  expect(findOne).toHaveBeenCalledWith({
    where: { telegramChatId: '123', isTelegramChatIdConfirmed: true },
  })
})
