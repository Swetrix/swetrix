import { useQuery } from '@tanstack/react-query'

import * as v2 from '~/api/v2/endpoints'
import type { BotDimension, BotParams } from '~/api/v2/types'
import { useCurrentProject } from '~/providers/CurrentProjectProvider'

export const useBotSummaryQuery = (params: BotParams) => {
  const { id: pid } = useCurrentProject()

  return useQuery({
    queryKey: ['v2', pid, 'bots', 'summary', params],
    queryFn: ({ signal }) => v2.getBotSummary(pid, params, signal),
  })
}

export const useBotTimeseriesQuery = (params: BotParams) => {
  const { id: pid } = useCurrentProject()

  return useQuery({
    queryKey: ['v2', pid, 'bots', 'timeseries', params],
    queryFn: ({ signal }) => v2.getBotTimeseries(pid, params, signal),
  })
}

export const useBotBreakdownQuery = (
  params: BotParams & { dimension: BotDimension },
  enabled: boolean,
) => {
  const { id: pid } = useCurrentProject()

  return useQuery({
    queryKey: ['v2', pid, 'bots', 'breakdown', params],
    queryFn: ({ signal }) => v2.getBotBreakdown(pid, params, signal),
    enabled,
  })
}

export const useBotReferralsQuery = (params: BotParams) => {
  const { id: pid } = useCurrentProject()

  return useQuery({
    queryKey: ['v2', pid, 'bots', 'referrals', params],
    queryFn: ({ signal }) => v2.getBotReferrals(pid, params, signal),
    enabled: params.scope === 'ai' && !params.purpose,
  })
}
