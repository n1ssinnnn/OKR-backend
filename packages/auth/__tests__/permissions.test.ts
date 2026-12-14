import { expect, test } from 'bun:test';
import { USER_ROLES, type UserRole } from '../../domains/entities/user';
import { roles, statement } from '../permissions';

const rolesAllowed = (resource: keyof typeof statement, action: string): UserRole[] =>
  USER_ROLES.filter((role) => roles[role].authorize({ [resource]: [action] } as never).success);

test.each(['create', 'update'])('admin and executive may %s cycles', (action) => {
  expect(rolesAllowed('cycle', action)).toEqual(['admin', 'executive']);
});

// Activating a cycle closes the current one, which ends its check-ins for everyone
test('only admin may activate cycles', () => {
  expect(rolesAllowed('cycle', 'activate')).toEqual(['admin']);
});

// Better Auth's own /api/auth/admin/* routes use these too, for users of every department
test.each([...statement.user])('only admin has the user permission %s', (action) => {
  expect(rolesAllowed('user', action)).toEqual(['admin']);
});
