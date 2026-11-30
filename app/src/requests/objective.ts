import { t } from 'elysia';
import { QueryPagingValidator } from './common';
import { OBJECTIVE_LEVELS, OBJECTIVE_STATUSES } from '../../../packages/domains/entities/objective';

// Optional enum query params use a union of literals: Elysia fills an optional
// t.UnionEnum with its first value when the param is missing, which would filter the list.
const optionalEnum = <T extends string>(values: readonly T[]) =>
  t.Optional(t.Union(values.map((value) => t.Literal(value))));

const requiredText = t.String({ minLength: 1, pattern: '\\S' }); // not empty or whitespace only

export const objectiveIdParams = t.Object({ id: t.String() });

export const listObjectivesQuery = t.Composite([
  QueryPagingValidator,
  t.Object({
    cycleId: t.Optional(t.String()),
    level: optionalEnum(OBJECTIVE_LEVELS),
    departmentId: t.Optional(t.String()),
    ownerId: t.Optional(t.String()),
    status: optionalEnum(OBJECTIVE_STATUSES),
    parentObjectiveId: t.Optional(t.String()),
    needsRealignment: t.Optional(t.Boolean()),
  }),
]);

export const updateObjectiveRequest = t.Object(
  {
    title: t.Optional(requiredText),
    // null or blank clears it
    details: t.Optional(t.Nullable(t.String())),
    ownerId: t.Optional(requiredText),
    // null removes the alignment
    parentObjectiveId: t.Optional(t.Nullable(t.String())),
  },
  { minProperties: 1 },
);

export const changeObjectiveStatusRequest = t.Object({
  status: t.UnionEnum(OBJECTIVE_STATUSES),
});

export const createObjectiveRequest = t.Object({
  cycleId: requiredText,
  level: t.UnionEnum(OBJECTIVE_LEVELS),
  title: requiredText,
  details: t.Optional(t.String()),
  // Required for department level; derived from the owner for individual; not allowed for company
  departmentId: t.Optional(t.String()),
  // Defaults to the signed-in user
  ownerId: t.Optional(t.String()),
  parentObjectiveId: t.Optional(t.String()),
});
