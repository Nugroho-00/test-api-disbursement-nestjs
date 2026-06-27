#!/usr/bin/env node
/**
 * Runs any command with DATABASE_URL assembled from the DB_* env parts.
 *
 * Usage:
 *   node scripts/with-db-url.js prisma migrate deploy
 *   node scripts/with-db-url.js ts-node prisma/seed.ts
 *
 * It loads .env (without overriding real env vars), composes DATABASE_URL from
 * DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_DATABASE/DB_SCHEMA, then execs the
 * given command. This lets the split env vars drive the Prisma CLI and seed,
 * which only understand a single DATABASE_URL.
 */
const { spawnSync } = require('child_process');
const { loadDotEnv, buildDatabaseUrl } = require('./build-db-url');

loadDotEnv();
process.env.DATABASE_URL = buildDatabaseUrl();

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/with-db-url.js <command> [args...]');
  process.exit(1);
}

const result = spawnSync(command, args, {
  stdio: 'inherit',
  shell: true,
  env: process.env,
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
