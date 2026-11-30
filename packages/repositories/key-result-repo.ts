import { and, eq, isNull } from 'drizzle-orm';
import { db, type DbOrTx } from '@db';
import { keyResult } from '@db/schema';

// Every method takes an optional `executor` (default: the root `db`). Pass the
// `tx` from a service-level `db.transaction(...)` to run the call inside it.
export class KeyResultRepository {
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
      .where(and(eq(keyResult.objectiveId, objectiveId), isNull(keyResult.deletedAt)))
      .returning({ id: keyResult.id });

    return rows.length;
  }
}
