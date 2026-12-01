import { asc, count, desc, eq, sql } from 'drizzle-orm';
import { createId } from '@paralleldrive/cuid2';
import { db, type DbOrTx } from '@db';
import { keyResultCheckIn, user } from '@db/schema';
import type { KeyResultCheckIn } from '@entities/key-result';
import {
  ORDER_DIRECTION,
  type OrderDirection,
  type PagingParams,
  type PagingResult,
} from '@entities/common';
import { Errors } from '../domains/errors';
import { buildPagingResult } from '../domains/helper/paging';

export type NewCheckIn = {
  keyResultId: string;
  previousValue: number;
  value: number;
  confidence: number | null;
  note: string | null;
};

// Check-in columns plus the author's name
const checkInColumns = {
  id: keyResultCheckIn.id,
  keyResultId: keyResultCheckIn.keyResultId,
  previousValue: keyResultCheckIn.previousValue,
  value: keyResultCheckIn.value,
  confidence: keyResultCheckIn.confidence,
  note: keyResultCheckIn.note,
  createdBy: keyResultCheckIn.createdBy,
  authorName: user.name,
  createdAt: keyResultCheckIn.createdAt,
};

// Check-ins are append-only: there is no update or delete.
// Every method takes an optional `executor` (default: the root `db`).
export class KeyResultCheckInRepository {
  async create(
    input: NewCheckIn,
    createdBy: string,
    executor: DbOrTx = db,
  ): Promise<KeyResultCheckIn> {
    const [row] = await executor
      .insert(keyResultCheckIn)
      // clock_timestamp(), not the column default now(): now() is when the transaction
      // started, before it waited for the key result lock, so concurrent check-ins would
      // be listed in a different order than they were applied (previousValue chain)
      .values({ id: createId(), ...input, createdBy, createdAt: sql`clock_timestamp()` })
      .returning({ id: keyResultCheckIn.id });

    const created = row && (await this.findById(row.id, executor));
    if (!created) {
      throw new Errors.InternalServerError('Failed to create check-in');
    }
    return created;
  }

  async findById(id: string, executor: DbOrTx = db): Promise<KeyResultCheckIn | null> {
    const [row] = await executor
      .select(checkInColumns)
      .from(keyResultCheckIn)
      .innerJoin(user, eq(user.id, keyResultCheckIn.createdBy))
      .where(eq(keyResultCheckIn.id, id))
      .limit(1);

    return row ?? null;
  }

  // Check-ins of one key result, by creation time (newest first by default)
  async findByKeyResultId(
    keyResultId: string,
    paging: PagingParams,
    orderDirection: OrderDirection,
    executor: DbOrTx = db,
  ): Promise<PagingResult<KeyResultCheckIn>> {
    const where = eq(keyResultCheckIn.keyResultId, keyResultId);
    const direction = orderDirection === ORDER_DIRECTION.ASC ? asc : desc;

    const [rows, countResult] = await Promise.all([
      executor
        .select(checkInColumns)
        .from(keyResultCheckIn)
        .innerJoin(user, eq(user.id, keyResultCheckIn.createdBy))
        .where(where)
        // id as tie-breaker so pages are stable when two check-ins share a timestamp
        .orderBy(direction(keyResultCheckIn.createdAt), asc(keyResultCheckIn.id))
        .limit(paging.perPage)
        .offset((paging.page - 1) * paging.perPage),
      executor.select({ total: count() }).from(keyResultCheckIn).where(where),
    ]);

    return buildPagingResult(rows, Number(countResult[0]?.total ?? 0), paging);
  }

  async existsForKeyResult(keyResultId: string, executor: DbOrTx = db): Promise<boolean> {
    const [row] = await executor
      .select({ id: keyResultCheckIn.id })
      .from(keyResultCheckIn)
      .where(eq(keyResultCheckIn.keyResultId, keyResultId))
      .limit(1);

    return row !== undefined;
  }
}
