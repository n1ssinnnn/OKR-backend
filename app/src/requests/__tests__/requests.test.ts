import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import { QueryPagingValidator } from '../common';
import {
  changeKeyResultStatusRequest,
  createCheckInRequest,
  createKeyResultRequest,
  listCheckInsQuery,
  updateKeyResultRequest,
} from '../key-result';
import { changeObjectiveStatusRequest, createObjectiveRequest } from '../objective';
import { createUserRequest, updateUserRequest, updateUserRoleRequest } from '../user';

// Requests go through Elysia, because the bugs covered here come from how it fills in
// missing values, not from the schemas alone.
const app = new Elysia()
  .post('/create-user', ({ body }) => body, { body: createUserRequest })
  .post('/update-user', ({ body }) => body, { body: updateUserRequest })
  .post('/update-user-role', ({ body }) => body, { body: updateUserRoleRequest })
  .post('/create-objective', ({ body }) => body, { body: createObjectiveRequest })
  .post('/objective-status', ({ body }) => body, { body: changeObjectiveStatusRequest })
  .post('/create-key-result', ({ body }) => body, { body: createKeyResultRequest })
  .post('/update-key-result', ({ body }) => body, { body: updateKeyResultRequest })
  .post('/key-result-status', ({ body }) => body, { body: changeKeyResultStatusRequest })
  .post('/check-in', ({ body }) => body, { body: createCheckInRequest })
  .get('/list', ({ query }) => query, { query: QueryPagingValidator })
  .get('/list-check-ins', ({ query }) => query, { query: listCheckInsQuery });

const post = async (path: string, body: object) => {
  const response = await app.handle(
    new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

const get = async (path: string) => {
  const response = await app.handle(new Request(`http://localhost${path}`));
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

const organization = { departmentId: 'd', positionId: 'p' };
const newUser = { firstName: 'A', lastName: 'B', email: 'a@example.com', ...organization };
const keyResult = {
  title: 'KR',
  details: null,
  unit: null,
  startValue: 0,
  targetValue: 10,
  weight: 100,
  ownerId: 'u',
};

describe('required enum fields', () => {
  const cases: [path: string, body: object, field: string, valid: string][] = [
    ['/create-user', newUser, 'role', 'employee'],
    ['/update-user', organization, 'role', 'employee'],
    ['/update-user-role', {}, 'role', 'manager'],
    ['/create-objective', { cycleId: 'c', title: 'O' }, 'level', 'individual'],
    ['/objective-status', {}, 'status', 'active'],
    ['/update-key-result', keyResult, 'metricType', 'currency'],
    ['/key-result-status', {}, 'status', 'done'],
  ];

  test.each(cases)('%s without the enum is rejected', async (path, body) => {
    expect((await post(path, body)).status).toBe(422);
  });

  test.each(cases)('%s with an unknown value is rejected', async (path, body, field) => {
    expect((await post(path, { ...body, [field]: 'nope' })).status).toBe(422);
  });

  test.each(cases)('%s keeps a valid value', async (path, body, field, valid) => {
    const result = await post(path, { ...body, [field]: valid });
    expect(result.status).toBe(200);
    expect(result.body[field]).toBe(valid);
  });
});

describe('optional enum fields', () => {
  test('a check-in without health leaves it out, so the key result keeps its health', async () => {
    const result = await post('/check-in', { value: 5 });
    expect(result.status).toBe(200);
    expect(result.body).not.toHaveProperty('health');
  });

  test('a check-in keeps the health that was sent', async () => {
    const result = await post('/check-in', { value: 5, health: 'at_risk' });
    expect(result.body.health).toBe('at_risk');
  });

  test('a new key result without metricType leaves the default to the service', async () => {
    const result = await post('/create-key-result', {
      objectiveId: 'o',
      title: 'KR',
      targetValue: 10,
      weight: 100,
    });
    expect(result.status).toBe(200);
    expect(result.body).not.toHaveProperty('metricType');
  });
});

describe.each(['/list', '/list-check-ins'])('paging of %s', (path) => {
  test.each([
    'page=0',
    'page=-1',
    'page=1.5',
    'page=99999999999999',
    'perPage=0',
    'perPage=-1',
    'perPage=1.5',
    'perPage=101',
  ])('%s is rejected', async (query) => {
    expect((await get(`${path}?${query}`)).status).toBe(422);
  });

  test('defaults to the first 10 rows', async () => {
    const result = await get(path);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ page: 1, perPage: 10, orderDirection: 'desc' });
  });

  test('accepts the largest page size', async () => {
    const result = await get(`${path}?page=2&perPage=100`);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ page: 2, perPage: 100 });
  });
});
