import '../../test/env';
import { describe, expect, test } from 'bun:test';
import { parseUserInput } from 'better-auth/db';
import { auth } from '../auth';

// What POST /api/auth/update-user accepts from a signed-in user about themselves.
// Department and role decide what they may see and manage, so only admins may set them.
describe('user fields set through Better Auth', () => {
  test.each(['departmentId', 'positionId', 'role', 'isActive'])(
    'users cannot change their own %s',
    (field) => {
      expect(() => parseUserInput(auth.options, { [field]: 'x' }, 'update')).toThrow();
    },
  );

  test('users can still change their own name', () => {
    expect(parseUserInput(auth.options, { firstName: 'New' }, 'update')).toMatchObject({
      firstName: 'New',
    });
  });
});
