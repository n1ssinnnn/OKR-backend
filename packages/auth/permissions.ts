import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements } from 'better-auth/plugins/admin/access';
import type { UserRole } from '../domains/entities/user';

// Resources and the actions on them, for rules that depend on the role alone. Objectives and key
// results also depend on department and owner: see packages/services/objective-access.ts
export const statement = {
  ...defaultStatements,
  // activate also closes the current cycle
  cycle: ['create', 'update', 'activate'],
} as const;

export const ac = createAccessControl(statement);

// Admin can do everything (adminAc leaves out "impersonate-admins", so the full statement is used)
export const admin = ac.newRole(statement);

export const executive = ac.newRole({ cycle: ['create', 'update'] });

// Managers act only within their own department, which a role cannot express. Granting e.g.
// user:update here would let them edit users of every department.
export const manager = ac.newRole({});

// Default role for new users; same as Better Auth's default "user" role (no admin permissions)
export const employee = ac.newRole({
  user: [],
  session: [],
});

// Keyed by UserRole so the roles here stay in sync with USER_ROLES
export const roles = { admin, executive, manager, employee } satisfies Record<UserRole, unknown>;
