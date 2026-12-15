import { SlidersHorizontalIcon } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'

import { V2Filter } from '~/api/v2/types'
import { botBreakdownOptions, getBotScope } from '~/hooks/v2/useBotQueries'
import { useV2CommonParams } from '~/hooks/v2/useV2Queries'
import { BOT_FILTERS } from '~/lib/v2Dimensions'
import Modal from '~/ui/Modal'
import {
  filterToUrlKey,
  filterToUrlValue,
  removeFiltersFromUrl,
} from '~/utils/analyticsUrl'

import { useViewProjectContext } from '../ViewProject'

import FilterRowsEditor from './FilterRowsEditor'

export const getFiltersUrlParams = (
  filters: V2Filter[],
  newFilters: V2Filter[],
  override: boolean,
  searchParams: URLSearchParams,
) => {
  const resultingFilters: V2Filter[] = []

  if (override) {
    resultingFilters.push(...newFilters)
  } else {
    const finalUniqueFiltersMap = new Map<string, V2Filter>()

    newFilters.forEach((filter) => {
      finalUniqueFiltersMap.set(
        `${filterToUrlKey(filter)}=${filterToUrlValue(filter)}`,
        filter,
      )
    })

    filters.forEach((filter) => {
      finalUniqueFiltersMap.set(
        `${filterToUrlKey(filter)}=${filterToUrlValue(filter)}`,
        filter,
      )
    })

    resultingFilters.push(...Array.from(finalUniqueFiltersMap.values()))
  }

  const newUrlParams = removeFiltersFromUrl(searchParams)

  resultingFilters.forEach((filter) => {
    newUrlParams.append(
      filterToUrlKey(filter, searchParams),
      filterToUrlValue(filter),
    )
  })

  return newUrlParams
}

interface SearchFiltersProps {
  showModal: boolean
  setShowModal: (show: boolean) => void
  tnMapping: Record<string, string>
  filters: V2Filter[]
  type: 'traffic' | 'errors' | 'bots'
  filterOptions?: string[]
}

const SearchFilters = ({
  showModal,
  setShowModal,
  tnMapping,
  filters,
  type,
  filterOptions,
}: SearchFiltersProps) => {
  const { t } = useTranslation('common')
  const [draftFilters, setDraftFilters] = useState<V2Filter[]>([])
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { timeBucket } = useViewProjectContext()
  const { pid, common } = useV2CommonParams(type)
  const scope = getBotScope(searchParams)

  const loadBotFilterValues = useCallback(
    async (dimension: string) => {
      const filter = BOT_FILTERS.find((item) => item.dimension === dimension)
      if (!filter) return []

      const { data } = await queryClient.ensureQueryData(
        botBreakdownOptions(pid, {
          ...common,
          scope,
          timeBucket,
          dimension: filter.breakdown,
          filters: [],
        }),
      )
      return data.map(({ name }) => name)
    },
    [pid, common, queryClient, scope, timeBucket],
  )

  const closeModal = () => {
    setShowModal(false)
    setTimeout(() => {
      setDraftFilters([])
    }, 300)
  }

  const onSubmit = () => {
    const newUrlParams = getFiltersUrlParams(
      filters,
      draftFilters,
      true,
      searchParams,
    )
    navigate({ search: newUrlParams.toString() })
    closeModal()
  }

  return (
    <Modal
      size='medium'
      onClose={closeModal}
      onSubmit={onSubmit}
      submitText={t('project.applyFilters')}
      submitDisabled={draftFilters.length === 0}
      title={
        <span className='flex items-center gap-2'>
          <SlidersHorizontalIcon className='h-5 w-5' />
          {t('project.filters')}
        </span>
      }
      message={
        <div className='min-h-[280px] space-y-4'>
          <FilterRowsEditor
            key={type === 'bots' ? searchParams.toString() : type}
            active={showModal}
            tnMapping={tnMapping}
            currentFilters={filters}
            type={type}
            filterOptions={filterOptions}
            loadFilterValues={type === 'bots' ? loadBotFilterValues : undefined}
            onChange={setDraftFilters}
            prefetchOnOpen
            showCurrentFilters
          />
        </div>
      }
      isOpened={showModal}
      submitType='regular'
      overflowVisible
    />
  )
}

export default SearchFilters
