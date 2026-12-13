import { and, asc, count, desc, eq, isNull, ne, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { createId } from '@paralleldrive/cuid2';
import { db, type DbOrTx } from '@db';
import { cycle } from '@db/schema';
import type { Cycle, CycleStatus } from '@entities/cycle';
import {
  ORDER_DIRECTION,
  type OrderingParams,
  type PagingParams,
  type PagingResult,
} from '@entities/common';
import type { CreateCycleRequest } from '../domains/dto/cycle';
import { Errors } from '../domains/errors';
import { buildPagingResult, sortColumn } from '../domains/helper/paging';

type CycleRow = typeof cycle.$inferSelect;

export type CycleFilter = {
  status?: CycleStatus;
};

// Columns a cycle list may be sorted by. Anything else falls back to createdAt,
// so an unknown `orderBy` from the query string can't break the query.
const SORTABLE_COLUMNS = {
  name: cycle.name,
  startAt: cycle.startAt,
  endAt: cycle.endAt,
  status: cycle.status,
  createdAt: cycle.createdAt,
  updatedAt: cycle.updatedAt,
} as const;

// Every read ignores soft-deleted cycles.
const notDeleted = isNull(cycle.deletedAt);

// Every method takes an optional `executor` (default: the root `db`). Pass the
// `tx` from a service-level `db.transaction(...)` to run the call inside it.
export class CycleRepository {
  private mapToEntity(row: CycleRow): Cycle {
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      startAt: row.startAt,
      endAt: row.endAt,
      status: row.status,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
      deletedBy: row.deletedBy,
      deletedAt: row.deletedAt,
    };
  }

  // Create a cycle. It always starts as 'planning' (column default);
  // use `activate` to make it the active cycle.
  async create(
    input: CreateCycleRequest,
    createdBy: string,
    executor: DbOrTx = db,
  ): Promise<Cycle> {
    const [row] = await executor
      .insert(cycle)
      .values({
        id: createId(),
        name: input.name,
        type: input.type, // undefined → column default 'quarterly'
        startAt: input.startAt,
        endAt: input.endAt,
        createdBy,
      })
      .returning();

    if (!row) {
      throw new Errors.InternalServerError('Failed to create cycle');
    }

    return this.mapToEntity(row);
  }

  // Find by ID (not deleted)
  async findById(id: string, executor: DbOrTx = db): Promise<Cycle | null> {
    const [row] = await executor
      .select()
      .from(cycle)
      .where(and(eq(cycle.id, id), notDeleted))
      .limit(1);

    return row ? this.mapToEntity(row) : null;
  }

  // The current active cycle, if any (at most one, enforced by cycle_single_active_idx)
  async findActive(executor: DbOrTx = db): Promise<Cycle | null> {
    const [row] = await executor
      .select()
      .from(cycle)
      .where(and(eq(cycle.status, 'active'), notDeleted))
      .limit(1);

    return row ? this.mapToEntity(row) : null;
  }

  // Find All (paged, optionally filtered by status)
  async findAll(
    paging: PagingParams,
    ordering: OrderingParams<Cycle>,
    filter: CycleFilter = {},
    executor: DbOrTx = db,
  ): Promise<PagingResult<Cycle>> {
    const conditions: SQL[] = [notDeleted];
    if (filter.status) conditions.push(eq(cycle.status, filter.status));
    const where = and(...conditions);

    const column = sortColumn<AnyPgColumn>(SORTABLE_COLUMNS, ordering.orderBy, cycle.createdAt);
    const direction = ordering.orderDirection === ORDER_DIRECTION.ASC ? asc : desc;

    const [rows, countResult] = await Promise.all([
      executor
        .select()
        .from(cycle)
        .where(where)
        // id as tie-breaker so pages are stable when the sort column has duplicates
        .orderBy(direction(column), asc(cycle.id))
        .limit(paging.perPage)
        .offset((paging.page - 1) * paging.perPage),
      executor.select({ total: count() }).from(cycle).where(where),
    ]);

    return buildPagingResult(
      rows.map((row) => this.mapToEntity(row)),
      Number(countResult[0]?.total ?? 0),
      paging,
    );
  }

  // Make a 'planning' cycle the active one, closing the current active cycle
  // in the same transaction.
  // Returns null (and changes nothing) if the cycle doesn't exist, is deleted,
  // or isn't in 'planning'. The service decides which error to report.
  // Always atomic on its own: with the root `db` it opens a transaction, and
  // with a caller's `tx` it runs as a savepoint inside that transaction.
  async activate(id: string, actorId: string, executor: DbOrTx = db): Promise<Cycle | null> {
    return executor.transaction(async (tx) => {
      // Lock the target row so a concurrent activate/delete can't change it under us
      const [target] = await tx
        .select({ status: cycle.status })
        .from(cycle)
        .where(and(eq(cycle.id, id), notDeleted))
        .for('update');

      if (!target || target.status !== 'planning') return null;

      // Close the currently active cycle (if any) first, so the
      // single-active unique index allows the update below.
      await tx
        .update(cycle)
        .set({ status: 'closed', updatedBy: actorId })
        .where(and(eq(cycle.status, 'active'), ne(cycle.id, id), notDeleted));

      const [activated] = await tx
        .update(cycle)
        .set({ status: 'active', updatedBy: actorId })
        .where(eq(cycle.id, id))
        .returning();

      if (!activated) {
        throw new Errors.InternalServerError('Failed to activate cycle');
      }

      return this.mapToEntity(activated);
    });
  }
}
