export const MIN_PASSWORD_CHARS = 8
export const MAX_PASSWORD_CHARS = 72
export const MAX_ANALYTICS_RETENTION_DAYS = 3650

export const isValidAnalyticsRetentionDays = (value: string) =>
  /^\d+$/.test(value) &&
  Number(value) >= 1 &&
  Number(value) <= MAX_ANALYTICS_RETENTION_DAYS

export const isValidEmail = (text: string) => text.match(/^\S+@\S+\.\S+$/)

export const isValidPassword = (text: string) =>
  text.length >= MIN_PASSWORD_CHARS
