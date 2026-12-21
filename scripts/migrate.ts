// Apply the SQL migrations in ./drizzle (the web app also does this on start).
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { pgConfig, migrationUrl } from '../src/lib/pg-config';

const pool = new pg.Pool(pgConfig(migrationUrl()));
await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
await pool.end();
console.log('migrations applied');
