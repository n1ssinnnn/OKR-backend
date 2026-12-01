import { describe, expect, test } from 'bun:test';
import type { Actor } from '../../domains/entities/user';
import { canCheckIn, type ManagedTarget } from '../objective-access';

describe('canCheckIn', () => {
  const departmentObjective: ManagedTarget = {
    level: 'department',
    departmentId: 'dept-a',
    ownerId: 'manager-a',
  };
  const individualObjective: ManagedTarget = {
    level: 'individual',
    departmentId: 'dept-a',
    ownerId: 'employee-a',
  };
  const actor = (id: string, role: Actor['role'], departmentId = 'dept-a'): Actor => ({
    id,
    role,
    departmentId,
  });

  test('KR owner who is an employee may check in', () =>
    expect(
      canCheckIn(actor('employee-a', 'employee'), departmentObjective, { ownerId: 'employee-a' }),
    ).toBe(true));

  test('employee of the same department who does not own the KR may not', () =>
    expect(
      canCheckIn(actor('employee-b', 'employee'), departmentObjective, { ownerId: 'employee-a' }),
    ).toBe(false));

  test("manager of the objective's department may check in for others", () =>
    expect(
      canCheckIn(actor('manager-a', 'manager'), departmentObjective, { ownerId: 'employee-a' }),
    ).toBe(true));

  test("executive may not check in on someone else's individual objective", () =>
    expect(
      canCheckIn(actor('exec', 'executive', 'dept-x'), individualObjective, {
        ownerId: 'employee-a',
      }),
    ).toBe(false));

  test('admin may check in', () =>
    expect(
      canCheckIn(actor('admin', 'admin', 'dept-x'), individualObjective, {
        ownerId: 'employee-a',
      }),
    ).toBe(true));
});
