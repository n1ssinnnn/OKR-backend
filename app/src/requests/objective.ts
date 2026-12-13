import { t } from 'elysia';
import { enumOf, QueryPagingValidator } from './common';
import { OBJECTIVE_LEVELS, OBJECTIVE_STATUSES } from '../../../packages/domains/entities/objective';

const requiredText = t.String({ minLength: 1, pattern: '\\S' }); // not empty or whitespace only

export const objectiveIdParams = t.Object({ id: t.String() });

export const listObjectivesQuery = t.Composite([
  QueryPagingValidator,
  t.Object({
    cycleId: t.Optional(t.String()),
    level: t.Optional(enumOf(OBJECTIVE_LEVELS)),
    departmentId: t.Optional(t.String()),
    ownerId: t.Optional(t.String()),
    status: t.Optional(enumOf(OBJECTIVE_STATUSES)),
    parentObjectiveId: t.Optional(t.String()),
    needsRealignment: t.Optional(t.Boolean()),
  }),
]);

// Full replacement of the editable fields: every field must be sent
export const updateObjectiveRequest = t.Object({
  title: requiredText,
  // null or blank clears it
  details: t.Nullable(t.String()),
  ownerId: requiredText,
  // null removes the alignment
  parentObjectiveId: t.Nullable(t.String()),
});

export const changeObjectiveStatusRequest = t.Object({
  status: enumOf(OBJECTIVE_STATUSES),
});

export const createObjectiveRequest = t.Object({
  cycleId: requiredText,
  level: enumOf(OBJECTIVE_LEVELS),
  title: requiredText,
  details: t.Optional(t.String()),
  // Required for department level; derived from the owner for individual; not allowed for company
  departmentId: t.Optional(t.String()),
  // Defaults to the signed-in user
  ownerId: t.Optional(t.String()),
  parentObjectiveId: t.Optional(t.String()),
});
