import type { ActionFunctionArgs } from 'react-router'
import { data } from 'react-router'

import { serverFetch } from '~/api/api.server'
import { getInstance } from '~/i18next.server'
import { isSelfhosted } from '~/lib/constants'
import {
  createHeadersWithCookies,
  redirectIfNotAuthenticated,
} from '~/utils/session.server'

export interface FeedbackActionData {
  success?: boolean
  error?: string
}

export async function loader() {
  return data(null, { status: 404 })
}

export async function action({ context, request }: ActionFunctionArgs) {
  const { t } = getInstance(context)
  if (isSelfhosted) {
    return data<FeedbackActionData>(
      { error: t('notFoundPage.title') },
      { status: 404 },
    )
  }

  redirectIfNotAuthenticated(request)

  const formData = await request.formData()
  const message = formData.get('message')?.toString().trim()

  if (!message) {
    return data<FeedbackActionData>(
      { error: t('feedback.errors.messageRequired') },
      { status: 400 },
    )
  }

  formData.set('message', message)

  const result = await serverFetch(request, 'user/feedback', {
    method: 'POST',
    body: formData,
  })

  if (result.error) {
    return data<FeedbackActionData>(
      {
        error: Array.isArray(result.error)
          ? result.error.join(', ')
          : result.error,
      },
      {
        status: result.status,
        headers: createHeadersWithCookies(result.cookies),
      },
    )
  }

  return data<FeedbackActionData>(
    { success: true },
    { headers: createHeadersWithCookies(result.cookies) },
  )
}
