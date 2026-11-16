// Apply the SQL migrations in ./drizzle (the web app also does this on start).
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://s2v:s2v@localhost:5432/s2v' });
await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
await pool.end();
console.log('migrations applied');
