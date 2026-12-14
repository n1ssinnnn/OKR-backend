import { t } from 'elysia';
import { ORDER_DIRECTION } from '../../../packages/domains/entities/common';

export const requiredText = t.String({ minLength: 1, pattern: '\\S' }); // not empty or whitespace only

// Use this for every enum, in bodies and in queries, instead of t.UnionEnum: when a t.UnionEnum
// field is missing, Elysia fills in its first value (e.g. role becomes 'admin') instead of
// rejecting the request or leaving the field out.
export const enumOf = <T extends string>(values: readonly T[]) =>
  t.Union(values.map((value) => t.Literal(value)));

export const QueryPagingValidator = t.Object({
  page: t.Integer({ default: 1, minimum: 1, maximum: 1_000_000 }),
  perPage: t.Integer({ default: 10, minimum: 1, maximum: 100 }),
  orderBy: t.String({ default: 'createdAt' }),
  orderDirection: t.Enum(ORDER_DIRECTION, { default: ORDER_DIRECTION.DESC }),
});
