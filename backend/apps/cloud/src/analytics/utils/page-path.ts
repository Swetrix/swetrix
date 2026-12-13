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

  let path = value.split(/[?#]/, 1)[0]
  if (!path) return null

  const absolute = /^https?:\/\/[^/\s]+(\/.*)?$/i.exec(path)
  if (absolute) {
    if (!URL.canParse(path)) return null
    path = absolute[1] || '/'
  } else {
    if (/^[a-z][a-z\d+.-]*:/i.test(path)) return null
    if (!path.startsWith('/')) path = `/${path}`
  }
  return path.slice(0, 2048)
}
