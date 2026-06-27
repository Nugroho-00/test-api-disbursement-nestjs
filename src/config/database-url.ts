/**
 * Builds the PostgreSQL connection string from discrete environment variables
 * (DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_DATABASE, DB_SCHEMA).
 *
 * Keeping the parts separate makes the configuration easier to read and reuse,
 * while Prisma still receives the single `DATABASE_URL` it expects. A full
 * `DATABASE_URL` (if provided) always wins, which is convenient for managed
 * hosts that hand out a ready-made connection string.
 *
 * NOTE: a CommonJS twin of this logic lives in `scripts/build-db-url.js` for the
 * Prisma CLI / seed wrappers, which run as plain Node without ts-node.
 */
export function buildDatabaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (env.DATABASE_URL && env.DATABASE_URL.trim()) {
    return env.DATABASE_URL;
  }

  const host = env.DB_HOST || 'localhost';
  const port = env.DB_PORT || '5432';
  const username = env.DB_USERNAME || 'postgres';
  const password = env.DB_PASSWORD || '';
  const database = env.DB_DATABASE || 'test_disbursement';
  const schema = env.DB_SCHEMA || 'public';

  const credentials = `${encodeURIComponent(username)}:${encodeURIComponent(password)}`;
  return `postgresql://${credentials}@${host}:${port}/${database}?schema=${schema}`;
}
