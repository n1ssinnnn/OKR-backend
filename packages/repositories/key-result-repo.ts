import { and, asc, eq, isNull } from 'drizzle-orm';
import { createId } from '@paralleldrive/cuid2';
import { db, type DbOrTx, type Tx } from '@db';
import { keyResult } from '@db/schema';
import type { KeyResult, KeyResultHealth, KeyResultStatus, MetricType } from '@entities/key-result';
import { Errors } from '../domains/errors';
import { keyResultProgress } from '../services/key-result-progress';

type KeyResultRow = typeof keyResult.$inferSelect;

// Values already checked and resolved by the service (owner filled in).
export type NewKeyResult = {
  objectiveId: string;
  title: string;
  details: string | null;
  metricType: MetricType;
  unit: string | null;
  startValue: number;
  targetValue: number;
  weight: number;
  ownerId: string;
};

// currentValue is only set when startValue changes before the first check-in
export type KeyResultChanges = Omit<NewKeyResult, 'objectiveId'> & { currentValue?: number };

// Every read ignores soft-deleted key results.
const notDeleted = isNull(keyResult.deletedAt);

// Every method takes an optional `executor` (default: the root `db`). Pass the
// `tx` from a service-level `db.transaction(...)` to run the call inside it.
export class KeyResultRepository {
  private mapToEntity(row: KeyResultRow): KeyResult {
    return {
      id: row.id,
      objectiveId: row.objectiveId,
      title: row.title,
      details: row.details,
      metricType: row.metricType,
      unit: row.unit,
      startValue: row.startValue,
      targetValue: row.targetValue,
      currentValue: row.currentValue,
      weight: row.weight,
      progress: keyResultProgress(row),
      status: row.status,
      health: row.health,
      ownerId: row.ownerId,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
      deletedBy: row.deletedBy,
      deletedAt: row.deletedAt,
    };
  }

  // Create a key result. currentValue starts at startValue; status 'active', health 'on_track'.
  async create(input: NewKeyResult, createdBy: string, executor: DbOrTx = db): Promise<KeyResult> {
    const [row] = await executor
      .insert(keyResult)
      .values({ id: createId(), ...input, currentValue: input.startValue, createdBy })
      .returning();

    if (!row) {
      throw new Errors.InternalServerError('Failed to create key result');
    }
    return this.mapToEntity(row);
  }

  async findById(id: string, executor: DbOrTx = db): Promise<KeyResult | null> {
    const [row] = await executor
      .select()
      .from(keyResult)
      .where(and(eq(keyResult.id, id), notDeleted))
      .limit(1);

    return row ? this.mapToEntity(row) : null;
  }

  // Same as findById, but locks the row until the transaction ends
  async findByIdForUpdate(id: string, tx: Tx): Promise<KeyResult | null> {
    const [row] = await tx
      .select()
      .from(keyResult)
      .where(and(eq(keyResult.id, id), notDeleted))
      .limit(1)
      .for('update');

    return row ? this.mapToEntity(row) : null;
  }

  // Key results of one objective, oldest first
  async findByObjectiveId(objectiveId: string, executor: DbOrTx = db): Promise<KeyResult[]> {
    const rows = await executor
      .select()
      .from(keyResult)
      .where(and(eq(keyResult.objectiveId, objectiveId), notDeleted))
      .orderBy(asc(keyResult.createdAt), asc(keyResult.id));

    return rows.map((row) => this.mapToEntity(row));
  }

  async update(
    id: string,
    changes: KeyResultChanges,
    updatedBy: string,
    executor: DbOrTx = db,
  ): Promise<KeyResult> {
    const [row] = await executor
      .update(keyResult)
      .set({ ...changes, updatedBy })
      .where(and(eq(keyResult.id, id), notDeleted))
      .returning();

    if (!row) {
      throw new Errors.InternalServerError('Failed to update key result');
    }
    return this.mapToEntity(row);
  }

  // Move a key result from `from` to `to`. Returns null (and changes nothing) if it is
  // deleted or no longer in `from`, so two concurrent changes cannot both apply.
  async updateStatus(
    id: string,
    from: KeyResultStatus,
    to: KeyResultStatus,
    updatedBy: string,
    executor: DbOrTx = db,
  ): Promise<KeyResult | null> {
    const [row] = await executor
      .update(keyResult)
      .set({ status: to, updatedBy })
      .where(and(eq(keyResult.id, id), notDeleted, eq(keyResult.status, from)))
      .returning();

    return row ? this.mapToEntity(row) : null;
  }

  // Set the value reported by a check-in, and the health when one was given
  async applyCheckIn(
    id: string,
    currentValue: number,
    health: KeyResultHealth | undefined,
    updatedBy: string,
    executor: DbOrTx = db,
  ): Promise<KeyResult> {
    const [row] = await executor
      .update(keyResult)
      .set({ currentValue, updatedBy, ...(health ? { health } : {}) })
      .where(and(eq(keyResult.id, id), notDeleted))
      .returning();

    if (!row) {
      throw new Errors.InternalServerError('Failed to apply check-in');
    }
    return this.mapToEntity(row);
  }

  async updateWeight(
    id: string,
    weight: number,
    updatedBy: string,
    executor: DbOrTx = db,
  ): Promise<void> {
    await executor
      .update(keyResult)
      .set({ weight, updatedBy })
      .where(and(eq(keyResult.id, id), notDeleted));
  }

  // Soft delete. Returns false if the key result does not exist or is already deleted.
  async softDelete(id: string, deletedBy: string, executor: DbOrTx = db): Promise<boolean> {
    const rows = await executor
      .update(keyResult)
      .set({ deletedAt: new Date(), deletedBy, updatedBy: deletedBy })
      .where(and(eq(keyResult.id, id), notDeleted))
      .returning({ id: keyResult.id });

    return rows.length > 0;
  }

  // Soft delete every key result of an objective that is not deleted yet.
  // Returns how many were deleted.
  async softDeleteByObjectiveId(
    objectiveId: string,
    deletedBy: string,
    executor: DbOrTx = db,
  ): Promise<number> {
    const rows = await executor
      .update(keyResult)
      .set({ deletedAt: new Date(), deletedBy, updatedBy: deletedBy })
      .where(and(eq(keyResult.objectiveId, objectiveId), notDeleted))
      .returning({ id: keyResult.id });

    return rows.length;
  }
}
