import type { UseInfiniteQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { LoaderView } from '~/pages/Project/View/components/LoaderView'
import { PanelErrorState } from '~/pages/Project/View/Panels'
import { RefetchIndicator } from '~/pages/Project/View/v2/loading'
import InfiniteScrollTrigger from '~/ui/InfiniteScrollTrigger'

interface QueryListProps {
  title?: string
  query: UseInfiniteQueryResult
  empty: boolean
  emptyState: ReactNode
  children: ReactNode
}

export const QueryList = ({
  title,
  query,
  empty,
  emptyState,
  children,
}: QueryListProps) => {
  if (query.isPending || (query.isPlaceholderData && empty)) {
    return <LoaderView title={title} />
  }

  if (query.isLoadingError) {
    return <PanelErrorState onRetry={() => void query.refetch()} />
  }

  return (
    <div className='relative'>
      {query.isRefetching ? <RefetchIndicator /> : null}
      {empty ? emptyState : children}
      {query.isFetchNextPageError ? (
        <PanelErrorState onRetry={() => void query.fetchNextPage()} />
      ) : (
        <InfiniteScrollTrigger
          hasMore={query.hasNextPage}
          isLoading={query.isFetchingNextPage}
          onLoadMore={() => void query.fetchNextPage()}
          disabled={query.isFetching}
          spinnerClassName='mr-0! ml-0!'
        />
      )}
    </div>
  )
}
