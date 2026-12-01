export const ORDER_DIRECTION = {
  ASC: 'asc',
  DESC: 'desc',
} as const;

export type PagingParams = {
  perPage: number;
  page: number;
};

export type PagingResult<T> = {
  data: T[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
};

export type OrderDirection = (typeof ORDER_DIRECTION)[keyof typeof ORDER_DIRECTION];

export type OrderingParams<T> = {
  orderBy: keyof T;
  orderDirection: OrderDirection;
};

export type SearchParams<T> = {
  [K in keyof T]?: string;
};

// Every key of T must be written out (the value may still be undefined), so
// forgetting one is a compile error. Used to build filters from query params.
export type AllKeys<T> = { [K in keyof Required<T>]: T[K] };

export type SuccessResponse = {
  isSuccess: boolean;
  message?: string;
};
