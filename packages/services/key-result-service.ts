import type { Tx } from '../db';
import { db } from '../db';
import { OPEN_CYCLE_STATUSES } from '../domains/entities/cycle';
import {
  KEY_RESULT_STATUS_TRANSITIONS,
  type KeyResult,
  type KeyResultStatus,
} from '../domains/entities/key-result';
import { OPEN_OBJECTIVE_STATUSES, type Objective } from '../domains/entities/objective';
import type { Actor } from '../domains/entities/user';
import type {
  CreateKeyResultRequest,
  DeleteKeyResultResult,
  ReallocateWeightsRequest,
  ReallocateWeightsResult,
  UpdateKeyResultRequest,
} from '../domains/dto/key-result';
import { Errors } from '../domains/errors';
import type { CycleRepository } from '../repositories/cycle-repo';
import type { KeyResultCheckInRepository } from '../repositories/key-result-check-in-repo';
import type { KeyResultRepository } from '../repositories/key-result-repo';
import type { ObjectiveRepository } from '../repositories/objective-repo';
import type { UserRepository } from '../repositories/user-repo';
import {
  recalculateObjectiveProgress,
  toStoredValue,
  toStoredWeight,
  weightAllocationError,
} from './key-result-progress';
import { assertCanManageObjective, canViewObjective } from './objective-access';

// Key results are managed by whoever may manage their objective (see objective-access).
// Every write runs in one transaction that locks the objective row first, then the
// key result row, and recomputes the objective's cached progress.
export class KeyResultService {
  constructor(
    private readonly keyResultRepo: KeyResultRepository,
    private readonly checkInRepo: KeyResultCheckInRepository,
    private readonly objectiveRepo: ObjectiveRepository,
    private readonly cycleRepo: CycleRepository,
    private readonly userRepo: UserRepository,
  ) {}

  // Key results of objectives the actor may not see get 404
  async getKeyResultById(id: string, actor: Actor): Promise<KeyResult> {
    try {
      const keyResult = await this.keyResultRepo.findById(id);
      const objective = keyResult && (await this.objectiveRepo.findById(keyResult.objectiveId));
      if (!keyResult || !objective || !canViewObjective(actor, objective)) {
        throw new Errors.NotFound('Key result not found');
      }
      return keyResult;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to get key result');
    }
  }

  async createKeyResult(input: CreateKeyResultRequest, actor: Actor): Promise<KeyResult> {
    try {
      const result = await db.transaction(async (tx) => {
        const objective = await this.lockVisibleObjective(input.objectiveId, actor, tx);
        await this.assertCanChange(objective, actor, tx);

        const { startValue, targetValue, weight } = this.toStoredMeasurement(
          input.startValue ?? 0,
          input.targetValue,
          input.weight,
        );
        const ownerId = await this.resolveOwner(
          input.ownerId?.trim() || objective.ownerId,
          objective,
          tx,
        );

        const created = await this.keyResultRepo.create(
          {
            objectiveId: objective.id,
            title: input.title.trim(),
            details: input.details?.trim() || null,
            metricType: input.metricType ?? 'number',
            unit: input.unit?.trim() || null,
            startValue,
            targetValue,
            weight,
            ownerId,
          },
          actor.id,
          tx,
        );
        await recalculateObjectiveProgress(
          objective.id,
          this.keyResultRepo,
          this.objectiveRepo,
          tx,
        );
        return created;
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to create key result');
    }
  }

  // Replaces every editable field of an active key result. startValue is fixed once the
  // key result has a check-in, so the check-in history keeps its meaning.
  async updateKeyResult(
    id: string,
    input: UpdateKeyResultRequest,
    actor: Actor,
  ): Promise<KeyResult> {
    try {
      const result = await db.transaction(async (tx) => {
        const { objective, keyResult } = await this.lockKeyResult(id, actor, tx);
        await this.assertCanChange(objective, actor, tx);

        if (keyResult.status !== 'active') {
          throw new Errors.Conflict(
            `Key result is ${keyResult.status} and can no longer be edited`,
          );
        }
        const { startValue, targetValue, weight } = this.toStoredMeasurement(
          input.startValue,
          input.targetValue,
          input.weight,
        );
        const startChanged = startValue !== keyResult.startValue;
        if (startChanged && (await this.checkInRepo.existsForKeyResult(id, tx))) {
          throw new Errors.Conflict('startValue cannot change after the first check-in');
        }

        const ownerId = input.ownerId.trim();
        if (ownerId !== keyResult.ownerId) await this.resolveOwner(ownerId, objective, tx);

        const updated = await this.keyResultRepo.update(
          id,
          {
            title: input.title.trim(),
            details: input.details?.trim() || null,
            metricType: input.metricType,
            unit: input.unit?.trim() || null,
            startValue,
            targetValue,
            weight,
            ownerId,
            // No check-in yet, so currentValue still equals the old startValue: move it along
            ...(startChanged ? { currentValue: startValue } : {}),
          },
          actor.id,
          tx,
        );
        await recalculateObjectiveProgress(
          objective.id,
          this.keyResultRepo,
          this.objectiveRepo,
          tx,
        );
        return updated;
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to update key result');
    }
  }

  // Forward only: active → done | cancelled (see KEY_RESULT_STATUS_TRANSITIONS)
  async changeKeyResultStatus(
    id: string,
    status: KeyResultStatus,
    actor: Actor,
  ): Promise<KeyResult> {
    try {
      const result = await db.transaction(async (tx) => {
        const { objective, keyResult } = await this.lockKeyResult(id, actor, tx);
        await this.assertCanChange(objective, actor, tx);

        const allowed = KEY_RESULT_STATUS_TRANSITIONS[keyResult.status];
        if (!allowed.includes(status)) {
          throw new Errors.Conflict(
            `Cannot change status from ${keyResult.status} to ${status}` +
              (allowed.length
                ? `; allowed: ${allowed.join(', ')}`
                : `; ${keyResult.status} is final`),
          );
        }

        const updated = await this.keyResultRepo.updateStatus(
          id,
          keyResult.status,
          status,
          actor.id,
          tx,
        );
        if (!updated) {
          throw new Errors.Conflict('Key result was changed meanwhile; reload it and try again');
        }
        await recalculateObjectiveProgress(
          objective.id,
          this.keyResultRepo,
          this.objectiveRepo,
          tx,
        );
        return updated;
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to change key result status');
    }
  }

  // Replace the weights of all the objective's key results that are not cancelled at once,
  // so they can be rebalanced to 100 (also while the objective is active)
  async reallocateWeights(
    input: ReallocateWeightsRequest,
    actor: Actor,
  ): Promise<ReallocateWeightsResult> {
    try {
      const result = await db.transaction(async (tx) => {
        const objective = await this.lockVisibleObjective(input.objectiveId, actor, tx);
        await this.assertCanChange(objective, actor, tx);

        const weights = input.weights.map((w) => ({
          keyResultId: w.keyResultId,
          weight: toStoredWeight(w.weight),
        }));
        if (weights.some((w) => w.weight <= 0)) {
          throw new Errors.BadRequest('weight must be at least 0.01');
        }
        const current = await this.keyResultRepo.findByObjectiveId(objective.id, tx);
        const problem = weightAllocationError(current, weights);
        if (problem) throw new Errors.BadRequest(problem);

        for (const w of weights) {
          await this.keyResultRepo.updateWeight(w.keyResultId, w.weight, actor.id, tx);
        }
        const objectiveProgress = await recalculateObjectiveProgress(
          objective.id,
          this.keyResultRepo,
          this.objectiveRepo,
          tx,
        );
        const keyResults = await this.keyResultRepo.findByObjectiveId(objective.id, tx);
        return { objectiveId: objective.id, keyResults, objectiveProgress };
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to update key result weights');
    }
  }

  // Soft delete, in any key result status, while the objective and cycle are open
  async deleteKeyResult(id: string, actor: Actor): Promise<DeleteKeyResultResult> {
    try {
      const result = await db.transaction(async (tx) => {
        const { objective } = await this.lockKeyResult(id, actor, tx);
        await this.assertCanChange(objective, actor, tx);

        if (!(await this.keyResultRepo.softDelete(id, actor.id, tx))) {
          throw new Errors.NotFound('Key result not found');
        }
        const objectiveProgress = await recalculateObjectiveProgress(
          objective.id,
          this.keyResultRepo,
          this.objectiveRepo,
          tx,
        );
        return { id, objectiveProgress };
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to delete key result');
    }
  }

  // Lock the objective, then the key result (the lock order every key result write uses)
  private async lockKeyResult(
    id: string,
    actor: Actor,
    tx: Tx,
  ): Promise<{ objective: Objective; keyResult: KeyResult }> {
    const found = await this.keyResultRepo.findById(id, tx);
    if (!found) throw new Errors.NotFound('Key result not found');

    const objective = await this.objectiveRepo.findByIdForUpdate(found.objectiveId, tx);
    if (!objective || !canViewObjective(actor, objective)) {
      throw new Errors.NotFound('Key result not found');
    }
    const keyResult = await this.keyResultRepo.findByIdForUpdate(id, tx);
    if (!keyResult) throw new Errors.NotFound('Key result not found');

    return { objective, keyResult };
  }

  private async lockVisibleObjective(id: string, actor: Actor, tx: Tx): Promise<Objective> {
    const objective = await this.objectiveRepo.findByIdForUpdate(id, tx);
    if (!objective || !canViewObjective(actor, objective)) {
      throw new Errors.NotFound('Objective not found');
    }
    return objective;
  }

  // Permission first, so a caller without it learns nothing about the objective's state
  private async assertCanChange(objective: Objective, actor: Actor, tx: Tx): Promise<void> {
    assertCanManageObjective(actor, objective);

    if (!(OPEN_OBJECTIVE_STATUSES as readonly string[]).includes(objective.status)) {
      throw new Errors.Conflict(
        `Objective is ${objective.status} and its key results can no longer be changed`,
      );
    }
    const cycle = await this.cycleRepo.findById(objective.cycleId, tx);
    if (!cycle) throw new Errors.NotFound(`Cycle not found: ${objective.cycleId}`);
    if (!OPEN_CYCLE_STATUSES.includes(cycle.status)) {
      throw new Errors.Conflict(`Cycle is ${cycle.status}; key results can no longer be changed`);
    }
  }

  // Round to what the numeric columns keep, then check the CHECK constraints ourselves,
  // so e.g. target 1.00001 vs start 1 is a 400 here instead of a 500 from Postgres
  private toStoredMeasurement(
    startValue: number,
    targetValue: number,
    weight: number,
  ): { startValue: number; targetValue: number; weight: number } {
    const stored = {
      startValue: toStoredValue(startValue),
      targetValue: toStoredValue(targetValue),
      weight: toStoredWeight(weight),
    };
    if (stored.startValue === stored.targetValue) {
      throw new Errors.BadRequest('targetValue must differ from startValue');
    }
    if (stored.weight <= 0) {
      throw new Errors.BadRequest('weight must be at least 0.01');
    }
    return stored;
  }

  // The owner must be an active user who can see the objective
  private async resolveOwner(ownerId: string, objective: Objective, tx: Tx): Promise<string> {
    const owner = await this.userRepo.findById(ownerId, tx);
    if (!owner) throw new Errors.NotFound(`Owner not found: ${ownerId}`);
    if (objective.departmentId !== null && owner.departmentId !== objective.departmentId) {
      throw new Errors.BadRequest('The key result owner must belong to the objective department');
    }
    return owner.id;
  }

  private toServiceError(error: unknown, fallbackMessage: string): Errors.ApiError {
    if (error instanceof Errors.ApiError) return error;
    const message = (error as { message?: string } | null)?.message;
    return new Errors.InternalServerError(message ?? fallbackMessage);
  }
}
