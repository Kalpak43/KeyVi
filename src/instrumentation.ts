/** Runs once when the server starts: apply database migrations. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { migrateOnStart } = await import('./lib/migrate');
    await migrateOnStart();
  }
}
