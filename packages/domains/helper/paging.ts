import type { PagingParams, PagingResult } from '../entities/common';

// The column for an `orderBy` from the query string, or `fallback` when it is not one of
// `columns`, so an unknown value can't break the query. Only own keys count ('toString' is unknown).
export const sortColumn = <C>(columns: Record<string, C>, orderBy: string, fallback: C): C =>
  Object.prototype.hasOwnProperty.call(columns, orderBy) ? columns[orderBy]! : fallback;

export function buildPagingResult<T>(
  data: T[],
  total: number,
  params: PagingParams,
): PagingResult<T> {
  return {
    data,
    total,
    page: params.page,
    perPage: params.perPage,
    totalPages: Math.ceil(total / params.perPage),
  };
}
