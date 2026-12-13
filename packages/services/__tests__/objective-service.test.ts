import '../../test/env';
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { db } from '../../db';
import type { Actor } from '../../domains/entities/user';
import { ObjectiveService } from '../objective-service';

const actor: Actor = { id: 'owner', role: 'employee', departmentId: 'dept' };
const draft = {
  id: 'o1',
  cycleId: 'c1',
  level: 'individual',
  departmentId: 'dept',
  ownerId: 'owner',
  status: 'draft',
};

// In-memory stand-ins. `onLock` runs when the objective row is locked: whatever a concurrent
// key result change committed while this transaction waited for the lock is visible after it.
const setup = (weightBefore: number, onLock: (state: { weight: number }) => void = () => {}) => {
  const state = { weight: weightBefore, status: 'draft' };
  const service = new ObjectiveService(
    {
      findById: async () => ({ ...draft, status: state.status }),
      findByIdForUpdate: async () => {
        onLock(state);
        return { ...draft, status: state.status };
      },
      updateStatus: async (_id: string, _from: string, to: string) => {
        state.status = to;
        return { ...draft, status: to };
      },
    } as never,
    { findById: async () => ({ id: 'c1', status: 'active' }) } as never,
    {} as never,
    {
      findByObjectiveId: async () =>
        state.weight > 0 ? [{ weight: state.weight, status: 'active' }] : [],
    } as never,
  );
  return { service, state };
};

describe('ObjectiveService.changeObjectiveStatus', () => {
  beforeEach(() => {
    spyOn(db, 'transaction').mockImplementation(((run: (tx: unknown) => unknown) =>
      run({})) as never);
  });
  afterEach(() => mock.restore());

  test('activates when the weights total 100', async () => {
    const { service, state } = setup(100);
    await service.changeObjectiveStatus('o1', 'active', actor);
    expect(state.status).toBe('active');
  });

  test('refuses to activate when the weights do not total 100', async () => {
    const { service, state } = setup(90);
    await expect(service.changeObjectiveStatus('o1', 'active', actor)).rejects.toThrow(
      'they total 90',
    );
    expect(state.status).toBe('draft');
  });

  test('checks the weights after locking, so a key result deleted meanwhile counts', async () => {
    const { service, state } = setup(100, (s) => (s.weight = 0));
    await expect(service.changeObjectiveStatus('o1', 'active', actor)).rejects.toThrow(
      'they total 0',
    );
    expect(state.status).toBe('draft');
  });
});
