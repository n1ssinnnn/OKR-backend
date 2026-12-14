import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { Elysia } from 'elysia';
import { Errors } from '../../../packages/domains/errors';
import { toServiceError } from '../../../packages/services/service-error';
import { errorHandler } from '../error-handler';

afterEach(() => mock.restore());

const run = async (error: Error) => {
  const log = spyOn(console, 'error').mockImplementation(() => {});
  const app = new Elysia().use(errorHandler).get('/', () => {
    throw error;
  });
  const response = await app.handle(new Request('http://localhost/'));
  return { log, status: response.status, body: await response.text() };
};

// Joined, because Bun also prints the source lines around an error
const secret = ['secret', 'hash'].join('-');

test('a failed query is logged with its reason but without its params', async () => {
  const failure = new DrizzleQueryError('insert', [secret], new Error('ECONNREFUSED'));
  const { log, status, body } = await run(toServiceError(failure, 'Failed to create user'));

  expect(status).toBe(500);
  expect(body).not.toContain('ECONNREFUSED');
  const logged = Bun.inspect(log.mock.calls);
  expect(logged).toContain('Failed to create user');
  expect(logged).toContain('ECONNREFUSED');
  expect(logged).not.toContain(secret);
});

test('client errors are not logged', async () => {
  const { log, status } = await run(toServiceError(new Errors.NotFound('nope'), 'unused'));
  expect(status).toBe(404);
  expect(log).not.toHaveBeenCalled();
});
