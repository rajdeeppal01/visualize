import {
  BlobNotFoundError,
  BlobPreconditionFailedError,
  BlobStoreNotFoundError,
  BlobStoreSuspendedError,
  del,
  get,
  head,
  put
} from '@vercel/blob';
import { neon } from '@neondatabase/serverless';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Creator, StoredPin, TopicId } from './types';

export interface DwellRecord {
  pinId: string;
  ms: number;
  ts: number;
}

export interface FeedbackRecord {
  pinId: string;
  action: 'save' | 'unsave' | 'hide' | 'more' | 'less' | 'follow' | 'unfollow';
  reason?: string;
  ts: number;
}

export interface UserRecord {
  uid: string;
  createdAt: number;
  updatedAt: number;
  sessionId: string;
  follows: string[];
  calibration: string[];
  calibrationSkipped: boolean;
  saves: { pinId: string; ts: number }[];
  dwell: DwellRecord[];
  hiddenPins: string[];
  hiddenCreators: string[];
  hiddenTopics: TopicId[];
  hiddenFamilies?: string[];
  // Timestamps let hides expire after 30 days. Legacy records without an
  // entry stay hidden; the ranker treats them as active.
  hiddenAt?: Record<string, number>;
  seen: Record<string, number>;
  feedback: FeedbackRecord[];
}

export interface IncomingEvent {
  uid: string;
  sessionId?: string;
  type:
    | 'impression'
    | 'open'
    | 'close'
    | 'dwell'
    | 'save'
    | 'unsave'
    | 'hide'
    | 'more_like'
    | 'less_like'
    | 'follow'
    | 'unfollow'
    | 'search'
    | 'tune'
    | 'calibrate';
  pinId?: string;
  position?: number;
  surface?: 'feed' | 'overlay' | 'similar' | 'calibration';
  dwellMs?: number;
  meta?: Record<string, unknown>;
}

const USERS_FILE = path.join(process.cwd(), 'data', 'users.json');
const USERS_LOCK = path.join(process.cwd(), 'data', 'users.lock');
const EVENTS_FILE = path.join(process.cwd(), 'data', 'events.jsonl');
const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN?.trim() ?? '';
const PROBE_KEY = 'health/storage-probe.txt';
const PROBE_STATE_KEY = 'probe:storage';
const PROBE_FILE = path.join(process.cwd(), 'data', 'health-probe.tmp');
const CAS_RETRIES = 8;
const RENAME_RETRIES = 8;
const LOCK_WAIT = 4000;
const LOCK_STALE = 5000;

type UsersFile = Record<string, UserRecord>;

let writeChain: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => undefined);
  return run;
}

/**
 * The queue only serialises one process. A live browser and `npm run contract`
 * touch the same file from different ones, so a retry waits a few milliseconds
 * instead of colliding again the instant it is ready.
 */
function backoff(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, attempt * 8 + Math.random() * 12));
}

// Hosted deployments use Postgres when DATABASE_URL is present, then Blob for
// older environments, and local dev keeps the JSON file. Postgres wins when
// both are configured so a suspended Blob store cannot shadow the replacement.
const onPostgres = Boolean(DATABASE_URL);
const database = onPostgres ? neon(DATABASE_URL) : null;
const onBlob = !onPostgres && Boolean(BLOB_TOKEN);
const userKey = (uid: string) => `users/${encodeURIComponent(uid)}.json`;
const stateKey = (uid: string) => `user:${uid}`;

export type StorageFailure = 'suspended' | 'unreachable' | 'conflict';

/**
 * The store refused an operation. `unreachable` and `suspended` mean the
 * visitor's record could not be read or written; `conflict` means another
 * write landed first and the caller's snapshot is stale.
 */
export class StorageError extends Error {
  constructor(
    readonly failure: StorageFailure,
    message: string,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = 'StorageError';
  }
}

export const STORAGE_MESSAGES: Record<StorageFailure, string> = {
  suspended: 'The storage store is paused by the host, so nothing can be saved right now.',
  unreachable: 'Storage could not be reached.',
  conflict: 'This record changed underneath the write. Try the action again.'
};

function classify(error: unknown): StorageFailure {
  if (error instanceof BlobPreconditionFailedError || error instanceof BlobNotFoundError) return 'conflict';
  if (error instanceof BlobStoreSuspendedError || error instanceof BlobStoreNotFoundError) return 'suspended';
  // The SDK does not tag every control-plane refusal, so the wording is the
  // only signal that the store is paused rather than merely unreachable.
  if (error instanceof Error && /suspend|paused|disabled|quota|payment/i.test(error.message)) return 'suspended';
  return 'unreachable';
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Only two of the three failures a probe can meet — a conflict needs no retry story. */
function statusOf(error: unknown): StorageStatus {
  return classify(error) === 'suspended' ? 'suspended' : 'unreachable';
}

function storageError(error: unknown, fallback: StorageFailure): StorageError {
  if (error instanceof StorageError) return error;
  const failure = classify(error);
  const message = error instanceof Error ? error.message : String(error);
  // The visitor-facing text is deliberately generic, so the host's own words go
  // to the platform logs with the classification. Without this a 503 says only
  // "could not be reached" and the real reason — a refused write, an expired
  // token, a store the billing paused — is invisible from outside the account.
  // Conflicts are excluded because they are retried, not reported.
  if (failure !== 'conflict') console.error(`storage ${failure}: ${message}`);
  return new StorageError(failure === 'conflict' ? fallback : failure, message, { cause: error });
}

interface LoadedUser {
  user: UserRecord | null;
  /** A hosted store carries one; the file store is guarded by a writer lock. */
  etag: string | null;
}

async function readUsers(): Promise<UsersFile> {
  let text: string;
  try {
    text = await fs.readFile(USERS_FILE, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new StorageError('unreachable', `The local user store could not be read: ${String(error)}`, {
      cause: error
    });
  }
  try {
    return JSON.parse(text) as UsersFile;
  } catch (error) {
    // A file we cannot parse is not a file with no visitors in it.
    throw new StorageError('unreachable', 'The local user store is not readable JSON.', { cause: error });
  }
}

const isLocked = (error: unknown) => ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '');

/**
 * Writes go through a temporary file so a reader sees either the whole old map
 * or the whole new one, never a half-written file that parses as nothing.
 * Windows refuses a rename over a file another process is reading, so the
 * rename gets retried rather than reported as an outage.
 */
async function writeUsers(users: UsersFile): Promise<void> {
  const temp = `${USERS_FILE}.${process.pid}.tmp`;
  try {
    await fs.mkdir(path.dirname(USERS_FILE), { recursive: true });
    await fs.writeFile(temp, JSON.stringify(users));
  } catch (error) {
    throw new StorageError('unreachable', `The local user store could not be written: ${String(error)}`, {
      cause: error
    });
  }
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.rename(temp, USERS_FILE);
      return;
    } catch (error) {
      if (isLocked(error) && attempt < RENAME_RETRIES) {
        await backoff(attempt);
        continue;
      }
      await fs.rm(temp, { force: true }).catch(() => undefined);
      throw new StorageError('unreachable', `The local user store could not be replaced: ${String(error)}`, {
        cause: error
      });
    }
  }
}

/**
 * Held with an exclusive create, the one filesystem operation every platform
 * guarantees to be atomic, so the lock works across processes too. Readers
 * need no lock: a rename swaps the whole file in one step.
 */
async function acquireLock(): Promise<void> {
  const started = Date.now();
  await fs.mkdir(path.dirname(USERS_LOCK), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.writeFile(USERS_LOCK, String(process.pid), { flag: 'wx' });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' && !isLocked(error)) {
        throw new StorageError('unreachable', `The user store lock could not be taken: ${String(error)}`, {
          cause: error
        });
      }
      // A writer that crashed must not lock the store shut behind it.
      const held = await fs.stat(USERS_LOCK).catch(() => null);
      if (held && Date.now() - held.mtimeMs > LOCK_STALE) {
        await fs.rm(USERS_LOCK, { force: true }).catch(() => undefined);
        continue;
      }
      if (Date.now() - started > LOCK_WAIT) {
        throw new StorageError('conflict', 'Another writer holds the local user store.');
      }
      await backoff(attempt);
    }
  }
}

async function withUsersWrite<T>(task: () => Promise<T>): Promise<T> {
  await acquireLock();
  try {
    return await task();
  } finally {
    await fs.rm(USERS_LOCK, { force: true }).catch(() => undefined);
  }
}

let postgresSchema: Promise<void> | null = null;

function ensurePostgresSchema(): Promise<void> {
  const db = database;
  if (!db) throw new Error('DATABASE_URL is not configured.');
  if (!postgresSchema) {
    postgresSchema = db`
      CREATE TABLE IF NOT EXISTS feed_state (
        key text PRIMARY KEY,
        record jsonb NOT NULL,
        version bigint NOT NULL DEFAULT 1,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `.then(() => undefined).catch((error: unknown) => {
      // A failed cold-start DDL must be retried by the next request rather than
      // cached for the lifetime of this serverless instance.
      postgresSchema = null;
      throw error;
    });
  }
  return postgresSchema;
}

let postgresEventsSchema: Promise<void> | null = null;

function ensureEventsSchema(): Promise<void> {
  const db = database;
  if (!db) throw new Error('DATABASE_URL is not configured.');
  if (!postgresEventsSchema) {
    postgresEventsSchema = db`
      CREATE TABLE IF NOT EXISTS feed_events (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        ts timestamptz NOT NULL DEFAULT now(),
        event jsonb NOT NULL
      )
    `.then(() => undefined).catch((error: unknown) => {
      postgresEventsSchema = null;
      throw error;
    });
  }
  return postgresEventsSchema;
}

/**
 * One file holds every visitor, so a local write keeps the lock across the
 * whole read-modify-write; otherwise a second writer commits over a record it
 * never read and that visitor is back to their first visit. Hosted stores keep
 * one record per visitor and a version check settles the same race.
 */
function withStoreWrite<T>(task: () => Promise<T>): Promise<T> {
  return onBlob || onPostgres ? task() : withUsersWrite(task);
}

async function loadUser(uid: string): Promise<LoadedUser> {
  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      const [row] = await db`SELECT record, version FROM feed_state WHERE key = ${stateKey(uid)}`;
      if (!row) return { user: null, etag: null };
      return { user: row.record as UserRecord, etag: String(row.version) };
    } catch (error) {
      throw storageError(error, 'unreachable');
    }
  }
  if (onBlob) {
    try {
      // useCache: false keeps read-modify-write honest; the CDN copy can lag.
      const result = await get(userKey(uid), { access: 'private', useCache: false, token: BLOB_TOKEN });
      if (!result?.stream) return { user: null, etag: null };
      const text = await new Response(result.stream).text();
      return { user: JSON.parse(text) as UserRecord, etag: result.blob.etag ?? null };
    } catch (error) {
      // A missing record is a normal first visit. Anything else is an outage
      // and must not be mistaken for one, or the next write would overwrite a
      // real profile with an empty one.
      if (error instanceof BlobNotFoundError) return { user: null, etag: null };
      throw storageError(error, 'unreachable');
    }
  }
  return { user: (await readUsers())[uid] ?? null, etag: null };
}

async function saveUser(user: UserRecord, etag: string | null): Promise<void> {
  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      const key = stateKey(user.uid);
      const record = JSON.stringify(user);
      const rows = etag === null
        ? await db`
            INSERT INTO feed_state (key, record)
            VALUES (${key}, ${record})
            ON CONFLICT (key) DO NOTHING
            RETURNING version
          `
        : await db`
            UPDATE feed_state
            SET record = ${record}, version = version + 1, updated_at = now()
            WHERE key = ${key} AND version = ${Number(etag)}
            RETURNING version
          `;
      if (!rows.length) throw new StorageError('conflict', STORAGE_MESSAGES.conflict);
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw storageError(error, 'conflict');
    }
    return;
  }
  if (onBlob) {
    try {
      await put(userKey(user.uid), JSON.stringify(user), {
        access: 'private',
        addRandomSuffix: false,
        // Compare-and-swap whenever we read a revision, so a concurrent write
        // surfaces as a conflict instead of being silently discarded.
        ...(etag ? { ifMatch: etag } : { allowOverwrite: true }),
        token: BLOB_TOKEN
      });
    } catch (error) {
      throw storageError(error, 'conflict');
    }
    return;
  }
  const users = await readUsers();
  users[user.uid] = user;
  await writeUsers(users);
}

async function dropUser(uid: string): Promise<void> {
  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      await db`DELETE FROM feed_state WHERE key = ${stateKey(uid)}`;
    } catch (error) {
      throw storageError(error, 'unreachable');
    }
    return;
  }
  if (onBlob) {
    try {
      await del(userKey(uid), { token: BLOB_TOKEN });
    } catch (error) {
      // Resetting a visitor with no stored record is already done.
      if (error instanceof BlobNotFoundError) return;
      throw storageError(error, 'unreachable');
    }
    return;
  }
  const users = await readUsers();
  delete users[uid];
  await writeUsers(users);
}

export function newUser(uid: string): UserRecord {
  const now = Date.now();
  return {
    uid,
    createdAt: now,
    updatedAt: now,
    sessionId: '',
    follows: [],
    calibration: [],
    calibrationSkipped: false,
    saves: [],
    dwell: [],
    hiddenPins: [],
    hiddenCreators: [],
    hiddenTopics: [],
    hiddenFamilies: [],
    hiddenAt: {},
    seen: {},
    feedback: []
  };
}

export type StorageStatus = 'ok' | 'suspended' | 'unreachable';

/**
 * Read-only access for ranking and hydration. A store outage degrades to an
 * empty profile — the feed must still render — but the status travels with it
 * so callers can say so instead of pretending the visitor is new.
 */
export async function readUser(uid: string): Promise<{ user: UserRecord; storage: StorageStatus }> {
  try {
    const { user } = await loadUser(uid);
    return { user: user ?? newUser(uid), storage: 'ok' };
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    return { user: newUser(uid), storage: error.failure === 'suspended' ? 'suspended' : 'unreachable' };
  }
}

export function mutateUser<T>(
  uid: string,
  mutate: (user: UserRecord) => T
): Promise<{ user: UserRecord; result: T }> {
  const work = async (): Promise<{ user: UserRecord; result: T }> => {
    for (let attempt = 1; ; attempt++) {
      const { user: existing, etag } = await loadUser(uid);
      const user = existing ?? newUser(uid);
      const result = mutate(user);
      user.updatedAt = Date.now();
      try {
        await saveUser(user, etag);
        return { user, result };
      } catch (error) {
        // Someone wrote in between: start again from their record so their
        // change survives alongside ours.
        if (error instanceof StorageError && error.failure === 'conflict' && attempt < CAS_RETRIES) {
          await backoff(attempt);
          continue;
        }
        throw error;
      }
    }
  };
  return enqueue(() => withStoreWrite(work));
}

export async function resetUser(uid: string): Promise<void> {
  await enqueue(() => withStoreWrite(() => dropUser(uid)));
}

async function probePostgres(): Promise<{
  mode: 'postgres';
  storage: StorageStatus;
  read: StorageStatus;
  write: StorageStatus;
  detail?: string;
}> {
  let read: StorageStatus = 'ok';
  let write: StorageStatus = 'ok';
  const details: string[] = [];

  try {
    await ensurePostgresSchema();
    const db = database;
    if (!db) throw new Error('DATABASE_URL is not configured.');
    await db`SELECT version FROM feed_state WHERE key = ${PROBE_STATE_KEY}`;
  } catch (error) {
    read = statusOf(error);
    details.push(`read: ${describe(error)}`);
  }

  try {
    await ensurePostgresSchema();
    const db = database;
    if (!db) throw new Error('DATABASE_URL is not configured.');
    const rows = await db`
      INSERT INTO feed_state (key, record)
      VALUES (${PROBE_STATE_KEY}, '{}'::jsonb)
      ON CONFLICT (key) DO UPDATE
      SET version = feed_state.version + 1, updated_at = now()
      RETURNING version
    `;
    if (!rows.length) throw new Error('The storage probe write returned no row.');
  } catch (error) {
    write = statusOf(error);
    details.push(`write: ${describe(error)}`);
  }

  const storage = read === 'ok' && write === 'ok' ? 'ok' : read !== 'ok' ? read : write;
  return {
    mode: 'postgres',
    storage,
    read,
    write,
    ...(details.length ? { detail: details.join(' · ') } : {})
  };
}

/**
 * One round trip against the live store, so an outage is diagnosable without
 * logs. Both halves are measured: a store that answers reads but refuses writes
 * is the failure that a read-only probe reports as healthy, and it is the one a
 * paused billing actually produces. `storage` is the verdict a caller gates on;
 * `read` and `write` say which half of the store is lying.
 */
export async function probeStorage(): Promise<{
  mode: 'postgres' | 'blob' | 'file';
  storage: StorageStatus;
  read: StorageStatus;
  write: StorageStatus;
  detail?: string;
}> {
  if (onPostgres) return probePostgres();
  if (!onBlob) {
    try {
      // Parsing is the check. A file that exists but cannot be read is not a
      // healthy store, and a fresh checkout with no file at all still passes.
      await readUsers();
      await fs.writeFile(PROBE_FILE, 'ok');
      await fs.unlink(PROBE_FILE);
    } catch (error) {
      return {
        mode: 'file',
        storage: 'unreachable',
        read: 'unreachable',
        write: 'unreachable',
        detail: error instanceof Error ? error.message : String(error)
      };
    }
    return { mode: 'file', storage: 'ok', read: 'ok', write: 'ok' };
  }

  let read: StorageStatus = 'ok';
  let write: StorageStatus = 'ok';
  const details: string[] = [];

  try {
    await head(PROBE_KEY, { token: BLOB_TOKEN });
  } catch (error) {
    // A store that has never held the probe file still reads fine, and the
    // write below is what creates it.
    if (!(error instanceof BlobNotFoundError)) {
      read = statusOf(error);
      details.push(`read: ${describe(error)}`);
    }
  }

  try {
    await put(PROBE_KEY, `visualize storage probe ${new Date().toISOString()}`, {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      token: BLOB_TOKEN
    });
  } catch (error) {
    write = statusOf(error);
    details.push(`write: ${describe(error)}`);
  }

  const storage = read === 'ok' && write === 'ok' ? 'ok' : read !== 'ok' ? read : write;
  return {
    mode: 'blob',
    storage,
    read,
    write,
    ...(details.length ? { detail: details.join(' · ') } : {})
  };
}

export async function appendEvent(event: IncomingEvent): Promise<void> {
  const record = { ts: Date.now(), ...event };
  if (onPostgres) {
    // The log only feeds the offline replay harness, never a response: a
    // dropped line costs one replay sample, a throw would cost the action.
    try {
      await ensureEventsSchema();
      const db = database;
      if (!db) return;
      await db`
        INSERT INTO feed_events (ts, event)
        VALUES (${new Date(record.ts)}, ${JSON.stringify(record)}::jsonb)
      `;
    } catch {
      // best-effort telemetry
    }
    return;
  }
  // Legacy Blob stores have no append primitive worth emulating; their event
  // log stays off, as before.
  if (onBlob) return;
  await fs.mkdir(path.dirname(EVENTS_FILE), { recursive: true });
  await fs.appendFile(EVENTS_FILE, JSON.stringify(record) + '\n');
}

export interface AccountRecord {
  handle: string;
  displayName: string;
  bio?: string;
  hue?: number;
  uid: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

const ACCOUNTS_FILE = path.join(process.cwd(), 'data', 'accounts.json');
const ACCOUNTS_LOCK = path.join(process.cwd(), 'data', 'accounts.lock');
const accountStateKey = (handle: string) => `account:${handle}`;
const accountBlobKey = (handle: string) => `accounts/${encodeURIComponent(handle)}.json`;

async function readAccountsFile(): Promise<Record<string, AccountRecord>> {
  try {
    const text = await fs.readFile(ACCOUNTS_FILE, 'utf8');
    return JSON.parse(text) as Record<string, AccountRecord>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new StorageError('unreachable', `The local account store could not be read: ${String(error)}`, {
      cause: error
    });
  }
}

async function writeAccountsFile(accounts: Record<string, AccountRecord>): Promise<void> {
  const temp = `${ACCOUNTS_FILE}.${process.pid}.tmp`;
  await fs.mkdir(path.dirname(ACCOUNTS_FILE), { recursive: true });
  await fs.writeFile(temp, JSON.stringify(accounts, null, 2));
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.rename(temp, ACCOUNTS_FILE);
      return;
    } catch (error) {
      if (isLocked(error) && attempt < RENAME_RETRIES) {
        await backoff(attempt);
        continue;
      }
      await fs.rm(temp, { force: true }).catch(() => undefined);
      throw new StorageError('unreachable', `The local account store could not be written: ${String(error)}`, {
        cause: error
      });
    }
  }
}

async function withAccountsWrite<T>(task: () => Promise<T>): Promise<T> {
  const started = Date.now();
  await fs.mkdir(path.dirname(ACCOUNTS_LOCK), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.writeFile(ACCOUNTS_LOCK, String(process.pid), { flag: 'wx' });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' && !isLocked(error)) {
        throw new StorageError('unreachable', `Account lock failed: ${String(error)}`, { cause: error });
      }
      const held = await fs.stat(ACCOUNTS_LOCK).catch(() => null);
      if (held && Date.now() - held.mtimeMs > LOCK_STALE) {
        await fs.rm(ACCOUNTS_LOCK, { force: true }).catch(() => undefined);
        continue;
      }
      if (Date.now() - started > LOCK_WAIT) {
        throw new StorageError('conflict', 'Another writer holds the local account store.');
      }
      await backoff(attempt);
    }
  }
  try {
    return await task();
  } finally {
    await fs.rm(ACCOUNTS_LOCK, { force: true }).catch(() => undefined);
  }
}

export async function readAccount(handle: string): Promise<AccountRecord | null> {
  const normalized = handle.trim().toLowerCase();
  if (!normalized) return null;

  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      const [row] = await db`SELECT record FROM feed_state WHERE key = ${accountStateKey(normalized)}`;
      return row ? (row.record as AccountRecord) : null;
    } catch (error) {
      throw storageError(error, 'unreachable');
    }
  }

  if (onBlob) {
    try {
      const result = await get(accountBlobKey(normalized), {
        access: 'private',
        useCache: false,
        token: BLOB_TOKEN
      });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      const text = await new Response(result.stream).text();
      return JSON.parse(text) as AccountRecord;
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw storageError(error, 'unreachable');
    }
  }

  const accounts = await readAccountsFile();
  return accounts[normalized] ?? null;
}

/** Returns false if the handle already exists. */
export async function createAccount(account: AccountRecord): Promise<boolean> {
  const normalized = account.handle.trim().toLowerCase();
  const record: AccountRecord = { ...account, handle: normalized };

  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      const rows = await db`
        INSERT INTO feed_state (key, record, version, updated_at)
        VALUES (${accountStateKey(normalized)}, ${JSON.stringify(record)}::jsonb, 1, now())
        ON CONFLICT (key) DO NOTHING
        RETURNING key
      `;
      return rows.length > 0;
    } catch (error) {
      throw storageError(error, 'unreachable');
    }
  }

  if (onBlob) {
    try {
      await put(accountBlobKey(normalized), JSON.stringify(record), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: 'application/json',
        token: BLOB_TOKEN
      });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      throw storageError(error, 'unreachable');
    }
  }

  return enqueue(() =>
    withAccountsWrite(async () => {
      const accounts = await readAccountsFile();
      if (accounts[normalized]) return false;
      accounts[normalized] = record;
      await writeAccountsFile(accounts);
      return true;
    })
  );
}

export async function updateAccount(
  handle: string,
  patch: { displayName?: string; bio?: string; hue?: number }
): Promise<AccountRecord | null> {
  const normalized = handle.trim().toLowerCase();
  if (!normalized) return null;

  const applyPatch = (current: AccountRecord): AccountRecord => ({
    ...current,
    ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
    ...(patch.bio !== undefined ? { bio: patch.bio } : {}),
    ...(patch.hue !== undefined ? { hue: patch.hue } : {})
  });

  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      const key = accountStateKey(normalized);
      for (let attempt = 0; ; attempt++) {
        const [row] = await db`SELECT record, version FROM feed_state WHERE key = ${key}`;
        if (!row) return null;
        const next = applyPatch(row.record as AccountRecord);
        // The version check makes a concurrent edit a conflict instead of a
        // silent overwrite: two tabs saving the same profile both land.
        const rows = await db`
          UPDATE feed_state
          SET record = ${JSON.stringify(next)}::jsonb, version = version + 1, updated_at = now()
          WHERE key = ${key} AND version = ${row.version}
          RETURNING version
        `;
        if (rows.length) return next;
        if (attempt >= CAS_RETRIES) throw new StorageError('conflict', STORAGE_MESSAGES.conflict);
        await backoff(attempt);
      }
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw storageError(error, 'unreachable');
    }
  }

  if (onBlob) {
    try {
      const existing = await readAccount(normalized);
      if (!existing) return null;
      const next = applyPatch(existing);
      await put(accountBlobKey(normalized), JSON.stringify(next), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json',
        token: BLOB_TOKEN
      });
      return next;
    } catch (error) {
      throw storageError(error, 'unreachable');
    }
  }

  return enqueue(() =>
    withAccountsWrite(async () => {
      const accounts = await readAccountsFile();
      const existing = accounts[normalized];
      if (!existing) return null;
      const next = applyPatch(existing);
      accounts[normalized] = next;
      await writeAccountsFile(accounts);
      return next;
    })
  );
}

/** Copies an anonymous visitor's taste/saves/follows into a newly created account uid. */
export async function cloneUserRecord(fromUid: string, toUid: string): Promise<void> {
  if (!fromUid || fromUid === toUid) return;
  const loaded = await loadUser(fromUid);
  if (!loaded.user) return;
  const source = loaded.user;
  await mutateUser(toUid, (target) => {
    target.follows = [...source.follows];
    target.calibration = [...source.calibration];
    target.calibrationSkipped = source.calibrationSkipped;
    target.saves = [...source.saves];
    target.dwell = [...source.dwell];
    target.hiddenPins = [...source.hiddenPins];
    target.hiddenCreators = [...source.hiddenCreators];
    target.hiddenTopics = [...source.hiddenTopics];
    target.hiddenFamilies = source.hiddenFamilies ? [...source.hiddenFamilies] : [];
    target.hiddenAt = source.hiddenAt ? { ...source.hiddenAt } : {};
    target.seen = { ...source.seen };
    target.feedback = [...source.feedback];
    return null;
  });
}

export interface UploadedPinRecord {
  pin: StoredPin;
  creator: Creator;
  ownerHandle: string;
}

const UPLOADS_FILE = path.join(process.cwd(), 'data', 'uploads.json');
const UPLOADS_LOCK = path.join(process.cwd(), 'data', 'uploads.lock');
const UPLOADS_DIR = path.join(process.cwd(), 'data', 'uploads');
const uploadPinKey = (pinId: string) => `upload_pin:${pinId}`;
const uploadMediaKey = (pinId: string, width: 480 | 960) => `upload_media:${pinId}:${width}`;

let uploadsCache: { at: number; items: UploadedPinRecord[] } | null = null;
const UPLOADS_CACHE_TTL = 8000;

async function readUploadsFile(): Promise<Record<string, UploadedPinRecord>> {
  try {
    const text = await fs.readFile(UPLOADS_FILE, 'utf8');
    return JSON.parse(text) as Record<string, UploadedPinRecord>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new StorageError('unreachable', `The local upload store could not be read: ${String(error)}`, {
      cause: error
    });
  }
}

async function writeUploadsFile(uploads: Record<string, UploadedPinRecord>): Promise<void> {
  const temp = `${UPLOADS_FILE}.${process.pid}.tmp`;
  await fs.mkdir(path.dirname(UPLOADS_FILE), { recursive: true });
  await fs.writeFile(temp, JSON.stringify(uploads));
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.rename(temp, UPLOADS_FILE);
      return;
    } catch (error) {
      if (isLocked(error) && attempt < RENAME_RETRIES) {
        await backoff(attempt);
        continue;
      }
      await fs.rm(temp, { force: true }).catch(() => undefined);
      throw new StorageError('unreachable', `The local upload store could not be written: ${String(error)}`, {
        cause: error
      });
    }
  }
}

async function withUploadsWrite<T>(task: () => Promise<T>): Promise<T> {
  const started = Date.now();
  await fs.mkdir(path.dirname(UPLOADS_LOCK), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.writeFile(UPLOADS_LOCK, String(process.pid), { flag: 'wx' });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' && !isLocked(error)) {
        throw new StorageError('unreachable', `Upload lock failed: ${String(error)}`, { cause: error });
      }
      const held = await fs.stat(UPLOADS_LOCK).catch(() => null);
      if (held && Date.now() - held.mtimeMs > LOCK_STALE) {
        await fs.rm(UPLOADS_LOCK, { force: true }).catch(() => undefined);
        continue;
      }
      if (Date.now() - started > LOCK_WAIT) {
        throw new StorageError('conflict', 'Another writer holds the local upload store.');
      }
      await backoff(attempt);
    }
  }
  try {
    return await task();
  } finally {
    await fs.rm(UPLOADS_LOCK, { force: true }).catch(() => undefined);
  }
}

export async function listUploadedPins(): Promise<UploadedPinRecord[]> {
  if (uploadsCache && Date.now() - uploadsCache.at < UPLOADS_CACHE_TTL) {
    return uploadsCache.items;
  }

  let items: UploadedPinRecord[] = [];
  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      const rows = await db`
        SELECT record FROM feed_state
        WHERE key LIKE 'upload_pin:%'
        ORDER BY updated_at DESC
        LIMIT 500
      `;
      items = rows.map((row) => row.record as UploadedPinRecord);
    } catch {
      return uploadsCache?.items ?? [];
    }
  } else if (onBlob) {
    items = [];
  } else {
    try {
      const map = await readUploadsFile();
      items = Object.values(map).sort((a, b) => b.pin.createdAt - a.pin.createdAt);
    } catch {
      items = [];
    }
  }

  uploadsCache = { at: Date.now(), items };
  return items;
}

export async function listUploadedPinsByHandle(handle: string): Promise<UploadedPinRecord[]> {
  const normalized = handle.trim().toLowerCase();
  if (!normalized) return [];
  const all = await listUploadedPins();
  return all.filter((entry) => entry.ownerHandle.toLowerCase() === normalized);
}

export async function saveUploadedPin(
  record: UploadedPinRecord,
  webp480: Buffer,
  webp960: Buffer
): Promise<void> {
  const pinId = record.pin.id;

  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      const media480 = JSON.stringify({ data: webp480.toString('base64') });
      const media960 = JSON.stringify({ data: webp960.toString('base64') });
      await db`
        INSERT INTO feed_state (key, record, version, updated_at)
        VALUES (${uploadMediaKey(pinId, 480)}, ${media480}::jsonb, 1, now())
        ON CONFLICT (key) DO UPDATE SET record = EXCLUDED.record, version = feed_state.version + 1, updated_at = now()
      `;
      await db`
        INSERT INTO feed_state (key, record, version, updated_at)
        VALUES (${uploadMediaKey(pinId, 960)}, ${media960}::jsonb, 1, now())
        ON CONFLICT (key) DO UPDATE SET record = EXCLUDED.record, version = feed_state.version + 1, updated_at = now()
      `;
      await db`
        INSERT INTO feed_state (key, record, version, updated_at)
        VALUES (${uploadPinKey(pinId)}, ${JSON.stringify(record)}::jsonb, 1, now())
        ON CONFLICT (key) DO UPDATE SET record = EXCLUDED.record, version = feed_state.version + 1, updated_at = now()
      `;
      uploadsCache = null;
      return;
    } catch (error) {
      throw storageError(error, 'unreachable');
    }
  }

  if (onBlob) {
    throw new StorageError('unreachable', 'Uploads require Postgres or local file storage.');
  }

  await enqueue(() =>
    withUploadsWrite(async () => {
      await fs.mkdir(UPLOADS_DIR, { recursive: true });
      await fs.writeFile(path.join(UPLOADS_DIR, `${pinId}-480.webp`), webp480);
      await fs.writeFile(path.join(UPLOADS_DIR, `${pinId}-960.webp`), webp960);
      const uploads = await readUploadsFile();
      uploads[pinId] = record;
      await writeUploadsFile(uploads);
    })
  );
  uploadsCache = null;
}

export async function readUploadedMedia(pinId: string, width: 480 | 960): Promise<Buffer | null> {
  if (!/^u-[a-z0-9-]+$/i.test(pinId)) return null;

  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) return null;
      const [row] = await db`SELECT record FROM feed_state WHERE key = ${uploadMediaKey(pinId, width)}`;
      const encoded = (row?.record as { data?: string } | undefined)?.data;
      return typeof encoded === 'string' ? Buffer.from(encoded, 'base64') : null;
    } catch {
      return null;
    }
  }

  if (onBlob) return null;

  try {
    return await fs.readFile(path.join(UPLOADS_DIR, `${pinId}-${width}.webp`));
  } catch {
    return null;
  }
}

export async function deleteUploadedPin(pinId: string, ownerHandle: string): Promise<boolean> {
  const normalized = ownerHandle.trim().toLowerCase();
  if (!/^u-[a-z0-9-]+$/i.test(pinId) || !normalized) return false;

  if (onPostgres) {
    try {
      await ensurePostgresSchema();
      const db = database;
      if (!db) throw new Error('DATABASE_URL is not configured.');
      const [row] = await db`SELECT record FROM feed_state WHERE key = ${uploadPinKey(pinId)}`;
      const existing = row?.record as UploadedPinRecord | undefined;
      if (!existing || existing.ownerHandle.toLowerCase() !== normalized) return false;
      await db`DELETE FROM feed_state WHERE key IN (${uploadPinKey(pinId)}, ${uploadMediaKey(pinId, 480)}, ${uploadMediaKey(pinId, 960)})`;
      uploadsCache = null;
      return true;
    } catch (error) {
      throw storageError(error, 'unreachable');
    }
  }

  if (onBlob) return false;

  const deleted = await enqueue(() =>
    withUploadsWrite(async () => {
      const uploads = await readUploadsFile();
      const existing = uploads[pinId];
      if (!existing || existing.ownerHandle.toLowerCase() !== normalized) return false;
      delete uploads[pinId];
      await writeUploadsFile(uploads);
      await fs.rm(path.join(UPLOADS_DIR, `${pinId}-480.webp`), { force: true }).catch(() => undefined);
      await fs.rm(path.join(UPLOADS_DIR, `${pinId}-960.webp`), { force: true }).catch(() => undefined);
      return true;
    })
  );
  uploadsCache = null;
  return deleted;
}
