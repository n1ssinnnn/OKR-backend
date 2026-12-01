import { db } from '../db';
import type { OrderDirection, PagingParams, PagingResult } from '../domains/entities/common';
import type { KeyResultCheckIn } from '../domains/entities/key-result';
import type { Actor } from '../domains/entities/user';
import type { CheckInResult, CreateCheckInRequest } from '../domains/dto/key-result';
import { Errors } from '../domains/errors';
import type { CycleRepository } from '../repositories/cycle-repo';
import type { KeyResultCheckInRepository } from '../repositories/key-result-check-in-repo';
import type { KeyResultRepository } from '../repositories/key-result-repo';
import type { ObjectiveRepository } from '../repositories/objective-repo';
import { recalculateObjectiveProgress, toStoredValue } from './key-result-progress';
import { assertCanCheckIn, canViewObjective } from './objective-access';

// Check-ins record a key result's new value. They are append-only: a wrong value is
// corrected with a new check-in. Allowed for the key result's owner or anyone who may
// manage its objective, only while the objective, its cycle and the key result are active.
export class CheckInService {
  constructor(
    private readonly keyResultRepo: KeyResultRepository,
    private readonly checkInRepo: KeyResultCheckInRepository,
    private readonly objectiveRepo: ObjectiveRepository,
    private readonly cycleRepo: CycleRepository,
  ) {}

  async getCheckIns(
    keyResultId: string,
    paging: PagingParams,
    orderDirection: OrderDirection,
    actor: Actor,
  ): Promise<PagingResult<KeyResultCheckIn>> {
    try {
      const keyResult = await this.keyResultRepo.findById(keyResultId);
      const objective = keyResult && (await this.objectiveRepo.findById(keyResult.objectiveId));
      if (!keyResult || !objective || !canViewObjective(actor, objective)) {
        throw new Errors.NotFound('Key result not found');
      }
      const result = await this.checkInRepo.findByKeyResultId(keyResultId, paging, orderDirection);
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to get check-ins');
    }
  }

  // One transaction: lock the objective, then the key result (so previousValue is the
  // value no other check-in is changing), write the check-in, update the key result and
  // recompute the objective's progress.
  async createCheckIn(
    keyResultId: string,
    input: CreateCheckInRequest,
    actor: Actor,
  ): Promise<CheckInResult> {
    try {
      // Stored as numeric(14, 4)
      const value = toStoredValue(input.value);
      const result = await db.transaction(async (tx) => {
        const found = await this.keyResultRepo.findById(keyResultId, tx);
        if (!found) throw new Errors.NotFound('Key result not found');

        const objective = await this.objectiveRepo.findByIdForUpdate(found.objectiveId, tx);
        if (!objective || !canViewObjective(actor, objective)) {
          throw new Errors.NotFound('Key result not found');
        }
        const locked = await this.keyResultRepo.findByIdForUpdate(keyResultId, tx);
        if (!locked) throw new Errors.NotFound('Key result not found');

        assertCanCheckIn(actor, objective, locked);

        if (objective.status !== 'active') {
          throw new Errors.Conflict(
            `Check-ins need an active objective; it is ${objective.status}`,
          );
        }
        const cycle = await this.cycleRepo.findById(objective.cycleId, tx);
        if (!cycle) throw new Errors.NotFound(`Cycle not found: ${objective.cycleId}`);
        if (cycle.status !== 'active') {
          throw new Errors.Conflict(`Check-ins need an active cycle; it is ${cycle.status}`);
        }
        if (locked.status !== 'active') {
          throw new Errors.Conflict(`Key result is ${locked.status}; check-ins are closed`);
        }

        const checkIn = await this.checkInRepo.create(
          {
            keyResultId,
            previousValue: locked.currentValue,
            value,
            confidence: input.confidence ?? null,
            note: input.note?.trim() || null,
          },
          actor.id,
          tx,
        );
        const keyResult = await this.keyResultRepo.applyCheckIn(
          keyResultId,
          value,
          input.health,
          actor.id,
          tx,
        );
        const objectiveProgress = await recalculateObjectiveProgress(
          objective.id,
          this.keyResultRepo,
          this.objectiveRepo,
          tx,
        );
        return { checkIn, keyResult, objectiveProgress };
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to create check-in');
    }
  }

  private toServiceError(error: unknown, fallbackMessage: string): Errors.ApiError {
    if (error instanceof Errors.ApiError) return error;
    const message = (error as { message?: string } | null)?.message;
    return new Errors.InternalServerError(message ?? fallbackMessage);
  }
}
