import type { PaginatedQueryArgs, PaginatedQueryReference } from "convex/react";
import { usePaginatedQuery } from "convex/react";
import { useEffect } from "react";

const pageSize = 100;

export function useAllPages<Q extends PaginatedQueryReference>(
  query: Q,
  args: PaginatedQueryArgs<Q>
) {
  const { results, status, loadMore } = usePaginatedQuery(query, args, {
    initialNumItems: pageSize,
  });
  useEffect(() => {
    if (status === "CanLoadMore") {
      loadMore(pageSize);
    }
  }, [status, loadMore]);
  return { results, status };
}
