/**
 * CommonJS helpers used by the Prisma CLI / seed wrappers (scripts/with-db-url.js).
 * These run as plain Node (no ts-node), so this is a small dependency-free twin
 * of src/config/database-url.ts plus a minimal .env loader.
 */
const fs = require('fs');
const path = require('path');

/** Loads KEY=VALUE pairs from a .env file without overriding existing env vars. */
function loadDotEnv(envPath = path.resolve(process.cwd(), '.env')) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** Mirror of buildDatabaseUrl() in src/config/database-url.ts. */
function buildDatabaseUrl(env = process.env) {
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

module.exports = { loadDotEnv, buildDatabaseUrl };
