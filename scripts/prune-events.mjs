// Prune the hosted event log: deletes feed_events rows older than a cutoff so
// the append-only table stays a replay corpus instead of growing forever
// (impressions alone fire ~20 rows per page view).
//
//   npm run prune-events -- --days 90            # delete events older than 90 days
//   npm run prune-events -- --days 90 --dry-run  # just report what would go
//
// --days is required and has no default: a delete that runs on a forgotten
// flag is a delete nobody decided on. DATABASE_URL comes from the environment
// or .env.local. Pull first if the pruned window has not been replayed yet.
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const ROOT = process.cwd();
const DAY_MS = 24 * 60 * 60 * 1000;

const arg = (name, fallback) => {
  const index = process.argv.indexOf('--' + name);
  const value = process.argv[index + 1];
  return index > -1 && value && !value.startsWith('--') ? value : fallback;
};
const flag = (name) => process.argv.includes('--' + name);

function loadDatabaseUrl() {
  const fromEnv = process.env.DATABASE_URL?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      if (trimmed.slice(0, eq).trim() !== 'DATABASE_URL') continue;
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (value) return value;
    }
  } catch {
    // no .env.local
  }
  return '';
}

const days = Number.parseInt(arg('days', ''), 10);
if (!Number.isFinite(days) || days <= 0) {
  console.error('Usage: npm run prune-events -- --days <N> [--dry-run]');
  console.error('Nothing is deleted without an explicit window.');
  process.exit(1);
}

const url = loadDatabaseUrl();
if (!url) {
  console.error('No DATABASE_URL in the environment or .env.local — nothing to prune.');
  process.exit(1);
}

const cutoff = new Date(Date.now() - days * DAY_MS);
const db = neon(url);

let count;
try {
  const rows = await db`SELECT count(*)::int AS n FROM feed_events WHERE ts < ${cutoff}`;
  count = rows[0].n;
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (/feed_events/.test(message) && /does not exist/i.test(message)) {
    console.error('No feed_events table in this database — nothing has been logged yet.');
    process.exit(1);
  }
  throw error;
}

console.log(`${count} event(s) older than ${cutoff.toISOString()} (${days} days).`);
if (!count) process.exit(0);

if (flag('dry-run')) {
  console.log('Dry run — nothing deleted.');
  process.exit(0);
}

await db`DELETE FROM feed_events WHERE ts < ${cutoff}`;
console.log(`Pruned ${count} event(s). Pull before pruning next time if the window has not been replayed.`);
