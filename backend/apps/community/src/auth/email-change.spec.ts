jest.mock('../common/constants', () => ({
  OIDC_ONLY_AUTH: false,
  redis: { getdel: jest.fn(), set: jest.fn(), eval: jest.fn() },
}))
jest.mock('../common/integrations/clickhouse', () => ({
  clickhouse: { query: jest.fn(), command: jest.fn(), insert: jest.fn() },
}))
jest.mock('../common/utils', () => ({ checkRateLimit: jest.fn() }))
jest.mock('../project/project.service', () => ({}))
jest.mock('../mailer/mailer.service', () => ({}))
jest.mock('../api-key/api-key.service', () => ({}))
jest.mock('./auth.service', () => ({}))

import { BadRequestException, ConflictException } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { redis } from '../common/constants'
import { clickhouse } from '../common/integrations/clickhouse'
import { LetterTemplate } from '../mailer/letter'
import { UserController } from '../user/user.controller'
import { UserService } from '../user/user.service'
import { AuthController } from './auth.controller'

const user = {
  id: randomUUID(),
  email: 'original@example.org',
  password: 'hash',
}
const body = { newEmail: 'NEW@example.org', password: 'current-password' }
const i18n = { t: (key: string) => key } as any

function setup() {
  const users = new UserService()
  const find = jest
    .spyOn(users, 'findOne')
    .mockImplementation(async ({ id }) =>
      id === user.id ? users.formatUser(user as any) : undefined,
    )
  const mail = { sendEmail: jest.fn() }
  const auth = { comparePassword: jest.fn().mockResolvedValue(true) }
  const controller = new AuthController(auth as any, users, mail as any)
  const stored = new Map<string, string>()
  jest.mocked(redis.set).mockImplementation(async (key, value) => {
    stored.set(String(key), String(value))
    return 'OK'
  })
  jest.mocked(redis.getdel).mockImplementation(async (key) => {
    const value = stored.get(String(key))
    stored.delete(String(key))
    return value ?? null
  })
  return { controller, users, find, mail, auth, stored }
}

const initialBaseUrl = process.env.BASE_URL
beforeEach(() => {
  jest.clearAllMocks()
  process.env.BASE_URL = 'https://analytics.example.org/'
})
afterEach(() => {
  if (initialBaseUrl === undefined) delete process.env.BASE_URL
  else process.env.BASE_URL = initialBaseUrl
  jest.restoreAllMocks()
})

it('rejects email changes via profile updates without writing confirmation tokens', async () => {
  const { users } = setup()
  const controller: UserController = Object.assign(
    Object.create(UserController.prototype),
    {
      userService: users,
      logger: { log: jest.fn() },
    },
  )
  await expect(
    controller.updateCurrentUser(
      {
        email: body.newEmail,
        timezone: 'UTC',
        timeFormat: '24-hour',
      },
      user.id,
    ),
  ).rejects.toThrow(BadRequestException)
  expect(redis.set).not.toHaveBeenCalled()
  expect(clickhouse.command).not.toHaveBeenCalled()
})

it('disables local email changes on OIDC-only instances', async () => {
  const { controller } = setup()
  const config = jest.requireMock('../common/constants')
  config.OIDC_ONLY_AUTH = true
  try {
    await expect(
      controller.requestChangeEmail(body, user.id, i18n),
    ).rejects.toThrow('auth.oidcOnlyMode')
    await expect(
      controller.confirmChangeEmail({ token: randomUUID() }, i18n),
    ).rejects.toThrow('auth.oidcOnlyMode')
    expect(redis.set).not.toHaveBeenCalled()
    expect(redis.getdel).not.toHaveBeenCalled()
  } finally {
    config.OIDC_ONLY_AUTH = false
  }
})

it('checks the current password before sending a confirmation', async () => {
  const { controller, auth, mail } = setup()
  auth.comparePassword.mockResolvedValue(false)
  await expect(
    controller.requestChangeEmail(body, user.id, i18n),
  ).rejects.toThrow(ConflictException)
  expect(mail.sendEmail).not.toHaveBeenCalled()
  expect(redis.set).not.toHaveBeenCalled()
})

it('binds one confirmation to the account and destination and notifies the original address', async () => {
  const { controller, mail } = setup()
  await controller.requestChangeEmail(body, user.id, i18n)
  const { url } = mail.sendEmail.mock.calls[0][2]
  expect(url).toMatch(
    /^https:\/\/analytics\.example\.org\/change-email\/[\w-]+$/,
  )
  expect(mail.sendEmail).toHaveBeenCalledWith(
    'new@example.org',
    LetterTemplate.MailAddressChangeConfirmation,
    { url },
  )
  const token = url.split('/').pop()
  await controller.confirmChangeEmail({ token }, i18n)
  expect(clickhouse.command).toHaveBeenCalledWith(
    expect.objectContaining({
      query_params: {
        id: user.id,
        previous: user.email,
        email: 'new@example.org',
      },
      clickhouse_settings: { mutations_sync: '2' },
    }),
  )
  expect(mail.sendEmail).toHaveBeenCalledWith(
    user.email,
    LetterTemplate.MailAddressHadChanged,
  )
  await expect(controller.confirmChangeEmail({ token }, i18n)).rejects.toThrow(
    ConflictException,
  )
  expect(clickhouse.command).toHaveBeenCalledTimes(1)
})

it('rejects old, invalid and stale confirmation tokens', async () => {
  const { controller, stored } = setup()
  const token = randomUUID()
  stored.set(
    `email_change:${token}`,
    JSON.stringify({ id: user.id, newEmail: body.newEmail }),
  )
  await expect(controller.confirmChangeEmail({ token }, i18n)).rejects.toThrow(
    ConflictException,
  )
  for (const data of [
    'invalid',
    'null',
    JSON.stringify({
      id: user.id,
      email: 'previous@example.org',
      newEmail: body.newEmail,
    }),
  ]) {
    stored.set(`email_change:v2:${token}`, data)
    await expect(
      controller.confirmChangeEmail({ token }, i18n),
    ).rejects.toThrow(ConflictException)
  }
  expect(clickhouse.command).not.toHaveBeenCalled()
})

it('checks for case-insensitive collisions again at confirmation under the same lock as registration', async () => {
  const { controller, mail, find, users } = setup()
  await controller.requestChangeEmail(body, user.id, i18n)
  const token = mail.sendEmail.mock.calls[0][2].url.split('/').pop()
  find.mockRestore()
  jest
    .mocked(clickhouse.query)
    .mockResolvedValue({ json: async () => ({ data: [user] }) } as any)
  await expect(controller.confirmChangeEmail({ token }, i18n)).rejects.toThrow(
    ConflictException,
  )
  await expect(
    users.create({ email: body.newEmail, password: 'hash' }),
  ).rejects.toThrow(ConflictException)
  expect(clickhouse.query).toHaveBeenCalledWith(
    expect.objectContaining({
      query: expect.stringContaining('lowerUTF8(email)'),
      query_params: { email: 'new@example.org' },
    }),
  )
  const [, first, second] = jest.mocked(redis.set).mock.calls
  expect(first[0]).toEqual(second[0])
  expect(redis.eval).toHaveBeenCalledTimes(2)
  expect(clickhouse.command).not.toHaveBeenCalled()
  expect(clickhouse.insert).not.toHaveBeenCalled()
})
