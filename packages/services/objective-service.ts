import type { OrderingParams, PagingParams, PagingResult } from '../domains/entities/common';
import type { CycleStatus } from '../domains/entities/cycle';
import type { Objective, ObjectiveLevel } from '../domains/entities/objective';
import type { Actor, User, UserRole } from '../domains/entities/user';
import type { CreateObjectiveRequest, ObjectiveFilter } from '../domains/dto/objective';
import { Errors } from '../domains/errors';
import type { CycleRepository } from '../repositories/cycle-repo';
import type { ObjectiveRepository } from '../repositories/objective-repo';
import type { UserRepository } from '../repositories/user-repo';

// Roles that see and manage objectives of every department
const ORGANIZATION_WIDE_ROLES: readonly UserRole[] = ['admin', 'executive'];

// Objectives can only be created or changed while their cycle is open
const OPEN_CYCLE_STATUSES: readonly CycleStatus[] = ['planning', 'active'];

// Strict alignment tree: individual → department → company
const PARENT_LEVEL: Record<ObjectiveLevel, ObjectiveLevel | null> = {
  company: null,
  department: 'company',
  individual: 'department',
};

// The fields that decide who may manage an objective
type ManagedTarget = Pick<Objective, 'level' | 'departmentId' | 'ownerId'>;

export class ObjectiveService {
  constructor(
    private readonly objectiveRepo: ObjectiveRepository,
    private readonly cycleRepo: CycleRepository,
    private readonly userRepo: UserRepository,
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
      return await this.objectiveRepo.findAll(paging, ordering, {
        ...filter,
        visibleToDepartmentId: this.seesAllDepartments(actor) ? undefined : actor.departmentId,
      });
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to get objectives');
    }
  }

  // Objectives the actor may not see get 404, so their existence is not revealed
  async getObjectiveById(id: string, actor: Actor): Promise<Objective> {
    try {
      return await this.getVisibleObjective(id, actor);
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
      this.assertCanManage(actor, target);

      await this.assertCycleOpen(input.cycleId);
      await this.assertValidParent(parentObjectiveId, {
        cycleId: input.cycleId,
        level: input.level,
        departmentId,
      });

      return await this.objectiveRepo.create(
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
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to create objective');
    }
  }

  private seesAllDepartments(actor: Actor): boolean {
    return ORGANIZATION_WIDE_ROLES.includes(actor.role);
  }

  private canView(actor: Actor, objective: Objective): boolean {
    return (
      this.seesAllDepartments(actor) ||
      objective.departmentId === null ||
      objective.departmentId === actor.departmentId
    );
  }

  // Who may create (and later edit) an objective, by level:
  // - company:    admin, executive
  // - department: admin, executive, manager of that department
  // - individual: admin, executive, the owner, manager of the owner's department
  private canManage(actor: Actor, target: ManagedTarget): boolean {
    if (this.seesAllDepartments(actor)) return true;

    const isDepartmentManager =
      actor.role === 'manager' && target.departmentId === actor.departmentId;

    switch (target.level) {
      case 'company':
        return false;
      case 'department':
        return isDepartmentManager;
      case 'individual':
        return target.ownerId === actor.id || isDepartmentManager;
    }
  }

  private assertCanManage(actor: Actor, target: ManagedTarget): void {
    if (!this.canManage(actor, target)) {
      throw new Errors.Forbidden(
        `You do not have permission to manage this ${target.level} objective`,
      );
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

  private async assertCycleOpen(cycleId: string): Promise<void> {
    const cycle = await this.cycleRepo.findById(cycleId);
    if (!cycle) throw new Errors.NotFound(`Cycle not found: ${cycleId}`);
    if (!OPEN_CYCLE_STATUSES.includes(cycle.status)) {
      throw new Errors.Conflict(`Cycle is ${cycle.status}; objectives can no longer be changed`);
    }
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
        `A ${child.level} objective must align to a ${expectedLevel} objective`,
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
    if (!objective || !this.canView(actor, objective)) {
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
