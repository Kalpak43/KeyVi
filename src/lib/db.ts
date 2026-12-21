import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '@/db/schema';
import { env } from './env';
import { pgConfig } from './pg-config';

const g = globalThis as unknown as { __s2vPool?: pg.Pool };

function pool(): pg.Pool {
  g.__s2vPool ??= new pg.Pool({ ...pgConfig(env.databaseUrl), max: 10 });
  return g.__s2vPool;
}

let _db: NodePgDatabase<typeof schema> | undefined;

/** Lazy, so importing this module during `next build` does not connect. */
export function db(): NodePgDatabase<typeof schema> {
  _db ??= drizzle(pool(), { schema });
  return _db;
}
