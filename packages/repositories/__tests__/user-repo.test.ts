import '../../test/env';
import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { db } from '../../db';
import type { User } from '../../domains/entities/user';
import { UserRepository } from '../user-repo';

// The SQL findAll would send, built by Drizzle without running it
const listSql = async (orderBy: string): Promise<string> => {
  const findMany = db.query.user.findMany.bind(db.query.user);
  let sql = '';
  spyOn(db.query.user, 'findMany').mockImplementation(((config: Parameters<typeof findMany>[0]) => {
    sql = findMany(config).toSQL().sql;
    return Promise.resolve([]);
  }) as never);
  spyOn(db, 'select').mockReturnValue({
    from: () => ({ where: () => Promise.resolve([{ total: 0 }]) }),
  } as never);

  await new UserRepository().findAll(
    { page: 1, perPage: 10 },
    { orderBy: orderBy as keyof User, orderDirection: 'asc' },
  );
  return sql;
};

describe('UserRepository.findAll ordering', () => {
  afterEach(() => mock.restore());

  test('sorts by a known column', async () => {
    expect(await listSql('email')).toMatch(/order by "user"\."email" asc/);
  });

  test.each(['nope', 'toString', 'sessions'])(
    'falls back to createdAt for unknown column %s',
    async (orderBy) => {
      expect(await listSql(orderBy)).toMatch(/order by "user"\."created_at" asc/);
    },
  );
});
