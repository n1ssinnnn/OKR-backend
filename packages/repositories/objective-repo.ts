import { and, asc, count, desc, eq, inArray, isNull, or, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { createId } from '@paralleldrive/cuid2';
import { db, type DbOrTx, type Tx } from '@db';
import { objective } from '@db/schema';
import {
  OPEN_OBJECTIVE_STATUSES,
  type Objective,
  type ObjectiveLevel,
  type ObjectiveStatus,
} from '@entities/objective';
import {
  ORDER_DIRECTION,
  type OrderingParams,
  type PagingParams,
  type PagingResult,
} from '@entities/common';
import type { ObjectiveFilter, UnlinkedChildObjective } from '../domains/dto/objective';
import { Errors } from '../domains/errors';
import { buildPagingResult, sortColumn } from '../domains/helper/paging';

type ObjectiveRow = typeof objective.$inferSelect;

// Values already checked and resolved by the service (department and owner filled in).
export type NewObjective = {
  cycleId: string;
  parentObjectiveId: string | null;
  departmentId: string | null;
  title: string;
  details: string | null;
  level: ObjectiveLevel;
  ownerId: string;
};

export type ObjectiveChanges = Partial<
  Pick<Objective, 'title' | 'details' | 'ownerId' | 'parentObjectiveId' | 'needsRealignment'>
>;

export type ObjectiveListFilter = ObjectiveFilter & {
  // When set, only company objectives and objectives of this department are returned.
  visibleToDepartmentId?: string;
};

// Columns an objective list may be sorted by. Anything else falls back to createdAt,
// so an unknown `orderBy` from the query string can't break the query.
const SORTABLE_COLUMNS = {
  title: objective.title,
  level: objective.level,
  status: objective.status,
  progress: objective.progress,
  createdAt: objective.createdAt,
  updatedAt: objective.updatedAt,
} as const;

// Every read ignores soft-deleted objectives.
const notDeleted = isNull(objective.deletedAt);

// Every method takes an optional `executor` (default: the root `db`). Pass the
// `tx` from a service-level `db.transaction(...)` to run the call inside it.
export class ObjectiveRepository {
  private mapToEntity(row: ObjectiveRow): Objective {
    return {
      id: row.id,
      cycleId: row.cycleId,
      parentObjectiveId: row.parentObjectiveId,
      needsRealignment: row.needsRealignment,
      departmentId: row.departmentId,
      title: row.title,
      details: row.details,
      level: row.level,
      status: row.status,
      progress: row.progress,
      ownerId: row.ownerId,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
      deletedBy: row.deletedBy,
      deletedAt: row.deletedAt,
    };
  }

  // Create an objective. It always starts as 'draft' with progress 0 (column defaults).
  async create(input: NewObjective, createdBy: string, executor: DbOrTx = db): Promise<Objective> {
    const [row] = await executor
      .insert(objective)
      .values({ id: createId(), ...input, createdBy })
      .returning();

    if (!row) {
      throw new Errors.InternalServerError('Failed to create objective');
    }

    return this.mapToEntity(row);
  }

  // Update an objective that is not deleted and still draft/active.
  // Returns null (and changes nothing) otherwise, e.g. when it was completed or
  // cancelled after the service checked it. The service decides which error to report.
  async update(
    id: string,
    changes: ObjectiveChanges,
    updatedBy: string,
    executor: DbOrTx = db,
  ): Promise<Objective | null> {
    const [row] = await executor
      .update(objective)
      .set({ ...changes, updatedBy })
      .where(
        and(eq(objective.id, id), notDeleted, inArray(objective.status, OPEN_OBJECTIVE_STATUSES)),
      )
      .returning();

    return row ? this.mapToEntity(row) : null;
  }

  // Move an objective from `from` to `to`. Returns null (and changes nothing) if it is
  // deleted or no longer in `from`, so two concurrent changes cannot both apply.
  async updateStatus(
    id: string,
    from: ObjectiveStatus,
    to: ObjectiveStatus,
    updatedBy: string,
    executor: DbOrTx = db,
  ): Promise<Objective | null> {
    const [row] = await executor
      .update(objective)
      .set({ status: to, updatedBy })
      .where(and(eq(objective.id, id), notDeleted, eq(objective.status, from)))
      .returning();

    return row ? this.mapToEntity(row) : null;
  }

  // Soft delete. Returns false if the objective does not exist or is already deleted.
  async softDelete(id: string, deletedBy: string, executor: DbOrTx = db): Promise<boolean> {
    const rows = await executor
      .update(objective)
      .set({ deletedAt: new Date(), deletedBy, updatedBy: deletedBy })
      .where(and(eq(objective.id, id), notDeleted))
      .returning({ id: objective.id });

    return rows.length > 0;
  }

  // Remove the alignment of every child of `parentId`. Open (draft/active) children are
  // flagged with needsRealignment; completed/cancelled ones can't be edited, so only unlinked.
  async unlinkChildren(
    parentId: string,
    updatedBy: string,
    executor: DbOrTx = db,
  ): Promise<UnlinkedChildObjective[]> {
    return executor
      .update(objective)
      .set({
        parentObjectiveId: null,
        needsRealignment: inArray(objective.status, OPEN_OBJECTIVE_STATUSES),
        updatedBy,
      })
      .where(and(eq(objective.parentObjectiveId, parentId), notDeleted))
      .returning({
        id: objective.id,
        title: objective.title,
        level: objective.level,
        ownerId: objective.ownerId,
      });
  }

  // Find by ID (not deleted)
  async findById(id: string, executor: DbOrTx = db): Promise<Objective | null> {
    const [row] = await executor
      .select()
      .from(objective)
      .where(and(eq(objective.id, id), notDeleted))
      .limit(1);

    return row ? this.mapToEntity(row) : null;
  }

  // Same as findById, but locks the row until the transaction ends. Every transaction
  // that changes a key result locks its objective first, so progress is recomputed
  // one change at a time per objective.
  async findByIdForUpdate(id: string, tx: Tx): Promise<Objective | null> {
    const [row] = await tx
      .select()
      .from(objective)
      .where(and(eq(objective.id, id), notDeleted))
      .limit(1)
      .for('update');

    return row ? this.mapToEntity(row) : null;
  }

  // Store the recomputed progress (weighted average of the key results)
  async updateProgress(id: string, progress: number, executor: DbOrTx = db): Promise<void> {
    await executor.update(objective).set({ progress }).where(eq(objective.id, id));
  }

  // Find All (paged, optionally filtered)
  async findAll(
    paging: PagingParams,
    ordering: OrderingParams<Objective>,
    filter: ObjectiveListFilter = {},
    executor: DbOrTx = db,
  ): Promise<PagingResult<Objective>> {
    const conditions: (SQL | undefined)[] = [notDeleted];
    if (filter.cycleId) conditions.push(eq(objective.cycleId, filter.cycleId));
    if (filter.level) conditions.push(eq(objective.level, filter.level));
    if (filter.departmentId) conditions.push(eq(objective.departmentId, filter.departmentId));
    if (filter.ownerId) conditions.push(eq(objective.ownerId, filter.ownerId));
    if (filter.status) conditions.push(eq(objective.status, filter.status));
    if (filter.parentObjectiveId) {
      conditions.push(eq(objective.parentObjectiveId, filter.parentObjectiveId));
    }
    if (filter.needsRealignment !== undefined) {
      conditions.push(eq(objective.needsRealignment, filter.needsRealignment));
    }
    if (filter.visibleToDepartmentId) {
      conditions.push(
        or(
          isNull(objective.departmentId),
          eq(objective.departmentId, filter.visibleToDepartmentId),
        ),
      );
    }
    const where = and(...conditions);

    const column = sortColumn<AnyPgColumn>(SORTABLE_COLUMNS, ordering.orderBy, objective.createdAt);
    const direction = ordering.orderDirection === ORDER_DIRECTION.ASC ? asc : desc;

    const [rows, countResult] = await Promise.all([
      executor
        .select()
        .from(objective)
        .where(where)
        // id as tie-breaker so pages are stable when the sort column has duplicates
        .orderBy(direction(column), asc(objective.id))
        .limit(paging.perPage)
        .offset((paging.page - 1) * paging.perPage),
      executor.select({ total: count() }).from(objective).where(where),
    ]);

    return buildPagingResult(
      rows.map((row) => this.mapToEntity(row)),
      Number(countResult[0]?.total ?? 0),
      paging,
    );
  }
}
