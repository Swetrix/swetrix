import { useEffect } from 'react'
import { useRevalidator } from 'react-router'

import { PROJECT_TWO_FACTOR_REQUIRED_EVENT } from '~/api/v2/client'

export function useProjectAccessRevalidation(projectId?: string) {
  const { revalidate } = useRevalidator()

  useEffect(() => {
    let pending = false
    const recheck = async () => {
      if (pending) return
      pending = true
      try {
        await revalidate()
      } finally {
        pending = false
      }
    }
    const onDenied = (event: Event) => {
      if ((event as CustomEvent<string>).detail === projectId) void recheck()
    }
    window.addEventListener(PROJECT_TWO_FACTOR_REQUIRED_EVENT, onDenied)
    window.addEventListener('focus', recheck)
    return () => {
      window.removeEventListener(PROJECT_TWO_FACTOR_REQUIRED_EVENT, onDenied)
      window.removeEventListener('focus', recheck)
    }
  }, [projectId, revalidate])
}
