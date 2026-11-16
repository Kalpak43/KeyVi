import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db } from './db';

/** Apply ./drizzle migrations. The database may still be starting, so retry for a minute. */
export async function migrateOnStart(): Promise<void> {
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  const folder = `${process.cwd()}/drizzle`;
  for (let attempt = 1; ; attempt++) {
    try {
      await migrate(db(), { migrationsFolder: folder });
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
