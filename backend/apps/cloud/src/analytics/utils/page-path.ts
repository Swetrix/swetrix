export const getPagePath = (page?: string | string[] | null) => {
  const value = Array.isArray(page) ? page[0] : page
  if (!value) return null

  const path = value.trim().split('#')[0].split('?')[0]
  if (!path.startsWith('/') || path.startsWith('//')) return null

  return path || '/'
}

export const getBotPagePath = (page?: string | null): string | null => {
  const value = page?.trim()
  if (!value || value.startsWith('//') || value.includes('\\')) return null

  let path: string
  if (/^https?:\/\//i.test(value)) {
    try {
      path = new URL(value).pathname
    } catch {
      return null
    }
  } else {
    if (/^[a-z][a-z\d+.-]*:/i.test(value)) return null
    path = value.split(/[?#]/, 1)[0]
    if (!path) return null
    if (!path.startsWith('/')) path = `/${path}`
  }
  return path.slice(0, 2048)
}
