import type { Objective } from '../domains/entities/objective';
import type { Actor, UserRole } from '../domains/entities/user';
import { Errors } from '../domains/errors';

// Who may see and manage objectives. Shared by the objective and objective comment
// services so both apply the same rules.

// Roles that see objectives of every department
const ORGANIZATION_WIDE_ROLES: readonly UserRole[] = ['admin', 'executive'];

// The fields that decide who may manage an objective
export type ManagedTarget = Pick<Objective, 'level' | 'departmentId' | 'ownerId'>;

export const seesAllDepartments = (actor: Actor): boolean =>
  ORGANIZATION_WIDE_ROLES.includes(actor.role);

// admin/executive see everything; others see company objectives and their own department's
export const canViewObjective = (
  actor: Actor,
  objective: Pick<Objective, 'departmentId'>,
): boolean =>
  seesAllDepartments(actor) ||
  objective.departmentId === null ||
  objective.departmentId === actor.departmentId;

// Who may create, edit, change the status of or delete an objective, by level:
// - company:    admin, executive
// - department: admin, executive, manager of that department
// - individual: admin, the owner, manager of the owner's department.
//   Executives cannot manage other people's individual objectives; they comment instead.
export const canManageObjective = (actor: Actor, target: ManagedTarget): boolean => {
  if (actor.role === 'admin') return true;

  const isExecutive = actor.role === 'executive';
  const isDepartmentManager =
    actor.role === 'manager' && target.departmentId === actor.departmentId;

  switch (target.level) {
    case 'company':
      return isExecutive;
    case 'department':
      return isExecutive || isDepartmentManager;
    case 'individual':
      return target.ownerId === actor.id || isDepartmentManager;
  }
};

export const assertCanManageObjective = (actor: Actor, target: ManagedTarget): void => {
  if (canManageObjective(actor, target)) return;

  const hint =
    actor.role === 'executive' && target.level === 'individual'
      ? '; leave a comment for its owner instead'
      : '';
  throw new Errors.Forbidden(
    `You do not have permission to manage this ${target.level} objective${hint}`,
  );
};
