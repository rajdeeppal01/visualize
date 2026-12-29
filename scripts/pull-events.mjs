// Pull the hosted event log down for replay: reads the append-only
// feed_events table in Neon Postgres and writes each row as one jsonl line,
// exactly the shape the local store appends, so `npm run replay` runs over
// production history unchanged.
//
//   npm run pull-events -- --force          # replace data/events.jsonl
//   npm run pull-events -- --append         # add hosted lines to the local log
//   npm run pull-events -- --out log.jsonl  # write somewhere else
//
// DATABASE_URL comes from the environment or .env.local. Read-only: the only
// statement this script runs is a SELECT.
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const ROOT = process.cwd();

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

const OUT_FILE = path.resolve(ROOT, arg('out', 'data/events.jsonl'));
const APPEND = flag('append');
const FORCE = flag('force');
const BATCH = 5000;

const url = loadDatabaseUrl();
if (!url) {
  console.error('No DATABASE_URL in the environment or .env.local — nothing to pull from.');
  process.exit(1);
}

const existing = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : '';
const isDefaultFile = OUT_FILE === path.resolve(ROOT, 'data/events.jsonl');
if (existing.trim() && isDefaultFile && !APPEND && !FORCE) {
  console.error(
    `data/events.jsonl already holds ${existing.split('\n').filter(Boolean).length} local lines.\n` +
      'Refusing to replace it silently. Choose one:\n' +
      '  npm run pull-events -- --append   # merge hosted lines into the local log\n' +
      '  npm run pull-events -- --force    # replace it with the hosted log\n' +
      '  npm run pull-events -- --out hosted.jsonl'
  );
  process.exit(1);
}

const db = neon(url);
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

let lastId = 0;
let count = 0;
let wroteFirst = false;
for (;;) {
  let rows;
  try {
    rows = await db`
      SELECT id, event FROM feed_events
      WHERE id > ${lastId}
      ORDER BY id ASC
      LIMIT ${BATCH}
    `;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (count === 0 && /feed_events/.test(message) && /does not exist/i.test(message)) {
      console.error('No feed_events table in this database — the hosted app has not logged events yet.');
      process.exit(1);
    }
    throw error;
  }
  if (!rows.length) break;
  const lines = rows.map((row) => JSON.stringify(row.event)).join('\n') + '\n';
  if (!wroteFirst && !APPEND) fs.writeFileSync(OUT_FILE, lines);
  else fs.appendFileSync(OUT_FILE, lines);
  wroteFirst = true;
  count += rows.length;
  lastId = Number(rows[rows.length - 1].id);
  if (rows.length < BATCH) break;
}

const rel = path.relative(ROOT, OUT_FILE) || OUT_FILE;
console.log(`Pulled ${count} hosted events → ${rel}`);
if (count) {
  console.log(
    isDefaultFile ? 'Replay with: npm run replay' : `Replay with: npm run replay -- --events ${rel}`
  );
}
