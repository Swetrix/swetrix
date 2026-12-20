import { createHash, randomBytes } from 'crypto'
import { redis } from '../../common/constants'

const codeKey = (code: string) =>
  `telegram:channel:${createHash('sha256').update(code).digest('hex')}`

export async function issueTelegramChannelCode(chatId: number) {
  const code = randomBytes(16).toString('hex')
  await redis.set(codeKey(code), String(chatId), 'EX', 10 * 60)
  return code
}

export async function consumeTelegramChannelCode(code: unknown) {
  if (typeof code !== 'string' || !/^[a-f0-9]{32}$/.test(code)) return null
  return redis.getdel(codeKey(code))
}
