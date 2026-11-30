import { and, asc, count, desc, eq, isNotNull, isNull, type SQL } from 'drizzle-orm';
import { createId } from '@paralleldrive/cuid2';
import { db, type DbOrTx } from '@db';
import { objectiveComment, user } from '@db/schema';
import type { ObjectiveComment } from '@entities/objective-comment';
import {
  ORDER_DIRECTION,
  type OrderDirection,
  type PagingParams,
  type PagingResult,
} from '@entities/common';
import type { ObjectiveCommentFilter } from '../domains/dto/objective-comment';
import { Errors } from '../domains/errors';
import { buildPagingResult } from '../domains/helper/paging';

// Comment columns plus the author's name
const commentColumns = {
  id: objectiveComment.id,
  objectiveId: objectiveComment.objectiveId,
  body: objectiveComment.body,
  createdBy: objectiveComment.createdBy,
  authorName: user.name,
  createdAt: objectiveComment.createdAt,
  resolvedBy: objectiveComment.resolvedBy,
  resolvedAt: objectiveComment.resolvedAt,
};

// Every method takes an optional `executor` (default: the root `db`). Pass the
// `tx` from a service-level `db.transaction(...)` to run the call inside it.
export class ObjectiveCommentRepository {
  async create(
    objectiveId: string,
    body: string,
    createdBy: string,
    executor: DbOrTx = db,
  ): Promise<ObjectiveComment> {
    const [row] = await executor
      .insert(objectiveComment)
      .values({ id: createId(), objectiveId, body, createdBy })
      .returning({ id: objectiveComment.id });

    const created = row && (await this.findById(row.id, executor));
    if (!created) {
      throw new Errors.InternalServerError('Failed to create comment');
    }
    return created;
  }

  async findById(id: string, executor: DbOrTx = db): Promise<ObjectiveComment | null> {
    const [row] = await executor
      .select(commentColumns)
      .from(objectiveComment)
      .innerJoin(user, eq(user.id, objectiveComment.createdBy))
      .where(eq(objectiveComment.id, id))
      .limit(1);

    return row ?? null;
  }

  // Comments of one objective, by creation time (newest first by default)
  async findByObjectiveId(
    objectiveId: string,
    paging: PagingParams,
    orderDirection: OrderDirection,
    filter: ObjectiveCommentFilter = {},
    executor: DbOrTx = db,
  ): Promise<PagingResult<ObjectiveComment>> {
    const conditions: SQL[] = [eq(objectiveComment.objectiveId, objectiveId)];
    if (filter.resolved === true) conditions.push(isNotNull(objectiveComment.resolvedAt));
    if (filter.resolved === false) conditions.push(isNull(objectiveComment.resolvedAt));
    const where = and(...conditions);

    const direction = orderDirection === ORDER_DIRECTION.ASC ? asc : desc;

    const [rows, countResult] = await Promise.all([
      executor
        .select(commentColumns)
        .from(objectiveComment)
        .innerJoin(user, eq(user.id, objectiveComment.createdBy))
        .where(where)
        // id as tie-breaker so pages are stable when two comments share a timestamp
        .orderBy(direction(objectiveComment.createdAt), asc(objectiveComment.id))
        .limit(paging.perPage)
        .offset((paging.page - 1) * paging.perPage),
      executor.select({ total: count() }).from(objectiveComment).where(where),
    ]);

    return buildPagingResult(rows, Number(countResult[0]?.total ?? 0), paging);
  }

  // Mark an open comment as resolved. Returns false if it is already resolved,
  // so two concurrent resolves cannot both apply.
  async resolve(id: string, resolvedBy: string, executor: DbOrTx = db): Promise<boolean> {
    const rows = await executor
      .update(objectiveComment)
      .set({ resolvedBy, resolvedAt: new Date() })
      .where(and(eq(objectiveComment.id, id), isNull(objectiveComment.resolvedAt)))
      .returning({ id: objectiveComment.id });

    return rows.length > 0;
  }
}
