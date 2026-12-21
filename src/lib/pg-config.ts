import type { PoolConfig } from 'pg';

/**
 * Pool settings for a Postgres URL. Local and in-compose databases stay plain; any other host (Supabase, RDS, ...)
 * gets TLS. Set DATABASE_CA to the provider's CA certificate (PEM text) to verify the server; without it the
 * connection is encrypted but the certificate is not checked. DATABASE_SSL=off forces plain, =on forces TLS.
 */
export function pgConfig(url: string): PoolConfig {
  const u = new URL(url);
  // sslmode in the URL would override our ssl option in pg-connection-string, so take it out
  const mode = u.searchParams.get('sslmode');
  u.searchParams.delete('sslmode');
  u.searchParams.delete('pgbouncer');
  const local = /^(localhost|127\.0\.0\.1|\[::1\]|postgres)$/.test(u.hostname);
  const force = process.env.DATABASE_SSL;
  const tls = force === 'on' || (force !== 'off' && (mode ? mode !== 'disable' : !local));
  const ca = process.env.DATABASE_CA?.replace(/\\n/g, '\n');
  return {
    connectionString: u.toString(),
    ssl: tls ? (ca ? { ca } : { rejectUnauthorized: false }) : undefined,
  };
}

/** The URL for schema migrations: DIRECT_URL (session pooler / direct) when set, else DATABASE_URL. */
export function migrationUrl(): string {
  return process.env.DIRECT_URL || process.env.DATABASE_URL || 'postgres://s2v:s2v@localhost:5432/s2v';
}
