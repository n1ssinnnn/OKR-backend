import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

config({ path: '.env' }); // or .env.local

const client = postgres(process.env.DATABASE_URL!);
export const db = drizzle(client, { schema });

// A transaction handle, as passed to the callback of `db.transaction`.
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Either the root connection or an open transaction. Repository methods take
// this as an optional last argument (defaulting to `db`) so a service can run
// calls on several repositories inside one transaction.
export type DbOrTx = typeof db | Tx;
