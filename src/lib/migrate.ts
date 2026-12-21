import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { pgConfig, migrationUrl } from './pg-config';

/** Apply ./drizzle migrations. The database may still be starting, so retry for a minute. */
export async function migrateOnStart(): Promise<void> {
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  const folder = `${process.cwd()}/drizzle`;
  for (let attempt = 1; ; attempt++) {
    try {
      // DIRECT_URL (session pooler) when set: DDL can misbehave through a transaction-mode pooler
      const pool = new pg.Pool({ ...pgConfig(migrationUrl()), max: 1 });
      try {
        await migrate(drizzle(pool), { migrationsFolder: folder });
      } finally {
        await pool.end().catch(() => {});
      }
      console.log('[s2v] database migrations applied');
      return;
    } catch (e) {
      if (attempt >= 30) {
        console.error('[s2v] migrations failed', e);
        return;
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
