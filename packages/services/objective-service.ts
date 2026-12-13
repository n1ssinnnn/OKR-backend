import type { OrderingParams, PagingParams, PagingResult } from '../domains/entities/common';
import { OPEN_CYCLE_STATUSES, type Cycle } from '../domains/entities/cycle';
import {
  OBJECTIVE_STATUS_TRANSITIONS,
  OPEN_OBJECTIVE_STATUSES,
  type Objective,
  type ObjectiveLevel,
  type ObjectiveStatus,
} from '../domains/entities/objective';
import type { Actor, User } from '../domains/entities/user';
import { db, type DbOrTx, type Tx } from '../db';
import type {
  CreateObjectiveRequest,
  DeleteObjectiveResult,
  ObjectiveDetail,
  ObjectiveFilter,
  UpdateObjectiveRequest,
} from '../domains/dto/objective';
import { Errors } from '../domains/errors';
import type { CycleRepository } from '../repositories/cycle-repo';
import type { KeyResultRepository } from '../repositories/key-result-repo';
import type { ObjectiveChanges, ObjectiveRepository } from '../repositories/objective-repo';
import type { UserRepository } from '../repositories/user-repo';
import {
  assertCanManageObjective,
  canViewObjective,
  seesAllDepartments,
  type ManagedTarget,
} from './objective-access';
import { weightTotal } from './key-result-progress';

// Strict alignment tree: individual → department → company
const PARENT_LEVEL: Record<ObjectiveLevel, ObjectiveLevel | null> = {
  company: null,
  department: 'company',
  individual: 'department',
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export class ObjectiveService {
  constructor(
    private readonly objectiveRepo: ObjectiveRepository,
    private readonly cycleRepo: CycleRepository,
    private readonly userRepo: UserRepository,
    private readonly keyResultRepo: KeyResultRepository,
  ) {}

  // List objectives the actor may see: everything for admin/executive,
  // company objectives plus their own department's for manager/employee.
  async getAllObjectives(
    paging: PagingParams,
    ordering: OrderingParams<Objective>,
    filter: ObjectiveFilter,
    actor: Actor,
  ): Promise<PagingResult<Objective>> {
    try {
      const result = await this.objectiveRepo.findAll(paging, ordering, {
        ...filter,
        visibleToDepartmentId: seesAllDepartments(actor) ? undefined : actor.departmentId,
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to get objectives');
    }
  }

  // Objectives the actor may not see get 404, so their existence is not revealed
  // Includes the objective's key results (not deleted, oldest first)
  async getObjectiveById(id: string, actor: Actor): Promise<ObjectiveDetail> {
    try {
      const objective = await this.getVisibleObjective(id, actor);
      const keyResults = await this.keyResultRepo.findByObjectiveId(id);
      const totalWeight = weightTotal(keyResults);
      return { ...objective, keyResults, totalWeight, weightsBalanced: totalWeight === 100 };
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to get objective');
    }
  }

  async createObjective(input: CreateObjectiveRequest, actor: Actor): Promise<Objective> {
    try {
      const title = input.title.trim();
      const details = input.details?.trim() || null;
      const ownerId = input.ownerId?.trim() || actor.id;
      const parentObjectiveId = input.parentObjectiveId?.trim() || null;

      const owner = await this.userRepo.findById(ownerId);
      if (!owner) throw new Errors.NotFound(`Owner not found: ${ownerId}`);

      const departmentId = this.resolveDepartmentId(input.level, input.departmentId?.trim(), owner);
      const target: ManagedTarget = { level: input.level, departmentId, ownerId };

      // Checked before the cycle and parent, so a caller without permission
      // cannot learn from 404 responses which of them exist
      assertCanManageObjective(actor, target);

      await this.assertCycleOpen(input.cycleId);
      await this.assertValidParent(parentObjectiveId, {
        cycleId: input.cycleId,
        level: input.level,
        departmentId,
      });

      const result = await this.objectiveRepo.create(
        {
          cycleId: input.cycleId,
          parentObjectiveId,
          departmentId,
          title,
          details,
          level: input.level,
          ownerId,
        },
        actor.id,
      );
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to create objective');
    }
  }

  // Replace title, details, owner and alignment of a draft/active objective in an open cycle.
  // Owner and parent are only checked when they change, so an unchanged parent that was
  // cancelled later does not block editing the title.
  // The actor must be allowed to manage the objective both before and after the change,
  // so e.g. an employee cannot hand their objective to a colleague.
  async updateObjective(
    id: string,
    input: UpdateObjectiveRequest,
    actor: Actor,
  ): Promise<Objective> {
    try {
      const current = await this.getVisibleObjective(id, actor);
      assertCanManageObjective(actor, current);
      this.assertOpen(current.status);
      await this.assertCycleOpen(current.cycleId);

      const changes: ObjectiveChanges = {
        title: input.title.trim(),
        details: input.details?.trim() || null,
      };

      const ownerId = input.ownerId.trim();
      if (ownerId !== current.ownerId) {
        const owner = await this.userRepo.findById(ownerId);
        if (!owner) throw new Errors.NotFound(`Owner not found: ${ownerId}`);
        if (current.departmentId !== null && owner.departmentId !== current.departmentId) {
          throw new Errors.BadRequest('The owner must belong to the objective department');
        }
        assertCanManageObjective(actor, { ...current, ownerId });
        changes.ownerId = ownerId;
      }

      const parentObjectiveId = input.parentObjectiveId?.trim() || null;
      if (parentObjectiveId !== current.parentObjectiveId) {
        await this.assertValidParent(parentObjectiveId, current);
        changes.parentObjectiveId = parentObjectiveId;
        // Aligning to a new parent resolves the flag set when the old parent was deleted
        if (parentObjectiveId !== null) changes.needsRealignment = false;
      }

      const updated = await this.objectiveRepo.update(id, changes, actor.id);
      if (!updated) {
        throw new Errors.Conflict('Objective was changed meanwhile; reload it and try again');
      }
      return updated;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to update objective');
    }
  }

  // Forward-only status changes (see OBJECTIVE_STATUS_TRANSITIONS), by whoever may
  // manage the objective, while its cycle is open. Activating also needs an active cycle
  // and key result weights totalling 100. The objective row is locked first, like every key
  // result write does, so the weights cannot change between the check and the update.
  async changeObjectiveStatus(
    id: string,
    status: ObjectiveStatus,
    actor: Actor,
  ): Promise<Objective> {
    try {
      const result = await db.transaction(async (tx) => {
        const current = await this.lockVisibleObjective(id, actor, tx);
        assertCanManageObjective(actor, current);

        const allowed = OBJECTIVE_STATUS_TRANSITIONS[current.status];
        if (!allowed.includes(status)) {
          throw new Errors.Conflict(
            `Cannot change status from ${current.status} to ${status}` +
              (allowed.length
                ? `; allowed: ${allowed.join(', ')}`
                : `; ${current.status} is final`),
          );
        }

        const cycle = await this.assertCycleOpen(current.cycleId, tx);
        if (status === 'active' && cycle.status !== 'active') {
          throw new Errors.Conflict(
            `Cycle is ${cycle.status}; objectives can be activated once the cycle is active`,
          );
        }
        if (status === 'active') {
          const totalWeight = weightTotal(await this.keyResultRepo.findByObjectiveId(id, tx));
          if (totalWeight !== 100) {
            throw new Errors.Conflict(
              `Key result weights must total 100 before activating; they total ${totalWeight}`,
            );
          }
        }

        const updated = await this.objectiveRepo.updateStatus(
          id,
          current.status,
          status,
          actor.id,
          tx,
        );
        if (!updated) {
          throw new Errors.Conflict('Objective was changed meanwhile; reload it and try again');
        }
        return updated;
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to change objective status');
    }
  }

  // Soft delete, in any status, while the cycle is open. In the same transaction its
  // key results are soft deleted and its children are unlinked; open children get
  // needsRealignment so their owners know to align them to another parent.
  async deleteObjective(id: string, actor: Actor): Promise<DeleteObjectiveResult> {
    try {
      const current = await this.getVisibleObjective(id, actor);
      assertCanManageObjective(actor, current);
      await this.assertCycleOpen(current.cycleId);

      const result = await db.transaction(async (tx) => {
        const deleted = await this.objectiveRepo.softDelete(id, actor.id, tx);
        if (!deleted) throw new Errors.NotFound('Objective not found');

        const [unlinkedChildren, deletedKeyResults] = await Promise.all([
          this.objectiveRepo.unlinkChildren(id, actor.id, tx),
          this.keyResultRepo.softDeleteByObjectiveId(id, actor.id, tx),
        ]);
        return { id, unlinkedChildren, deletedKeyResults };
      });
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to delete objective');
    }
  }

  private assertOpen(status: ObjectiveStatus): void {
    if (!(OPEN_OBJECTIVE_STATUSES as readonly ObjectiveStatus[]).includes(status)) {
      throw new Errors.Conflict(`Objective is ${status} and can no longer be changed`);
    }
  }

  // Company objectives have no department, department objectives name theirs
  // (and the owner must work there), individual objectives take the owner's.
  private resolveDepartmentId(
    level: ObjectiveLevel,
    departmentId: string | undefined,
    owner: User,
  ): string | null {
    switch (level) {
      case 'company':
        if (departmentId) {
          throw new Errors.BadRequest('Company objectives cannot have a department');
        }
        return null;
      case 'department':
        if (!departmentId) {
          throw new Errors.BadRequest('departmentId is required for department objectives');
        }
        if (owner.departmentId !== departmentId) {
          throw new Errors.BadRequest('The owner must belong to the objective department');
        }
        return departmentId;
      case 'individual':
        if (departmentId && departmentId !== owner.departmentId) {
          throw new Errors.BadRequest(
            "An individual objective's department must be its owner's department",
          );
        }
        return owner.departmentId;
    }
  }

  private async assertCycleOpen(cycleId: string, executor: DbOrTx = db): Promise<Cycle> {
    const cycle = await this.cycleRepo.findById(cycleId, executor);
    if (!cycle) throw new Errors.NotFound(`Cycle not found: ${cycleId}`);
    if (!OPEN_CYCLE_STATUSES.includes(cycle.status)) {
      throw new Errors.Conflict(`Cycle is ${cycle.status}; objectives can no longer be changed`);
    }
    return cycle;
  }

  // Strict tree: the parent is in the same cycle, exactly one level up,
  // in the same department when it is a department objective, and not cancelled.
  private async assertValidParent(
    parentObjectiveId: string | null,
    child: Pick<Objective, 'cycleId' | 'level' | 'departmentId'>,
  ): Promise<void> {
    if (!parentObjectiveId) return;

    const expectedLevel = PARENT_LEVEL[child.level];
    if (!expectedLevel) {
      throw new Errors.BadRequest('Company objectives cannot align to a parent objective');
    }

    const parent = await this.objectiveRepo.findById(parentObjectiveId);
    if (!parent) throw new Errors.NotFound(`Parent objective not found: ${parentObjectiveId}`);

    if (parent.cycleId !== child.cycleId) {
      throw new Errors.BadRequest('The parent objective must be in the same cycle');
    }
    if (parent.level !== expectedLevel) {
      throw new Errors.BadRequest(
        `${capitalize(child.level)} objectives must align to a ${expectedLevel} objective`,
      );
    }
    if (expectedLevel === 'department' && parent.departmentId !== child.departmentId) {
      throw new Errors.BadRequest('The parent objective must be in the same department');
    }
    if (parent.status === 'cancelled') {
      throw new Errors.BadRequest('Cannot align to a cancelled objective');
    }
  }

  private async getVisibleObjective(id: string, actor: Actor): Promise<Objective> {
    const objective = await this.objectiveRepo.findById(id);
    if (!objective || !canViewObjective(actor, objective)) {
      throw new Errors.NotFound('Objective not found');
    }
    return objective;
  }

  private async lockVisibleObjective(id: string, actor: Actor, tx: Tx): Promise<Objective> {
    const objective = await this.objectiveRepo.findByIdForUpdate(id, tx);
    if (!objective || !canViewObjective(actor, objective)) {
      throw new Errors.NotFound('Objective not found');
    }
    return objective;
  }

  private toServiceError(error: unknown, fallbackMessage: string): Errors.ApiError {
    if (error instanceof Errors.ApiError) return error;
    const message = (error as { message?: string } | null)?.message;
    return new Errors.InternalServerError(message ?? fallbackMessage);
  }
}
