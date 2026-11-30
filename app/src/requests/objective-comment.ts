import { t } from 'elysia';
import { QueryPagingValidator } from './common';

export const objectiveCommentParams = t.Object({ id: t.String(), commentId: t.String() });

// Comments are always sorted by creation time, so there is no orderBy
export const listObjectiveCommentsQuery = t.Composite([
  t.Omit(QueryPagingValidator, ['orderBy']),
  t.Object({
    // true = only resolved, false = only open
    resolved: t.Optional(t.Boolean()),
  }),
]);

export const createObjectiveCommentRequest = t.Object({
  body: t.String({ minLength: 1, maxLength: 5000, pattern: '\\S' }), // not empty or whitespace only
});
