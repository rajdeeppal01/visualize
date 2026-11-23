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
import fs from 'node:fs/promises';
import path from 'node:path';
import type { TopicId } from './types';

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
const EVENTS_FILE = path.join(process.cwd(), 'data', 'events.jsonl');
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN?.trim() ?? '';
const PROBE_KEY = 'health/storage-probe.txt';
const CAS_RETRIES = 3;

type UsersFile = Record<string, UserRecord>;

let writeChain: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => undefined);
  return run;
}

// Vercel's serverless filesystem is read-only, so hosted deployments keep one
// private blob per visitor and local dev keeps the JSON file.
const onBlob = Boolean(BLOB_TOKEN);
const userKey = (uid: string) => `users/${encodeURIComponent(uid)}.json`;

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

function storageError(error: unknown, fallback: StorageFailure): StorageError {
  if (error instanceof StorageError) return error;
  const failure = classify(error);
  const message = error instanceof Error ? error.message : String(error);
  return new StorageError(failure === 'conflict' ? fallback : failure, message, { cause: error });
}

async function readUsers(): Promise<UsersFile> {
  try {
    return JSON.parse(await fs.readFile(USERS_FILE, 'utf8')) as UsersFile;
  } catch {
    return {};
  }
}

async function writeUsers(users: UsersFile): Promise<void> {
  await fs.mkdir(path.dirname(USERS_FILE), { recursive: true });
  await fs.writeFile(USERS_FILE, JSON.stringify(users));
}

interface LoadedUser {
  user: UserRecord | null;
  /** Present only when a record was read; lets the write assert it still matches. */
  etag: string | null;
}

async function loadUser(uid: string): Promise<LoadedUser> {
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
  return enqueue(async () => {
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
        if (error instanceof StorageError && error.failure === 'conflict' && attempt < CAS_RETRIES) continue;
        throw error;
      }
    }
  });
}

export async function resetUser(uid: string): Promise<void> {
  await enqueue(() => dropUser(uid));
}

/** One round trip against the live store, so a suspension is diagnosable without logs. */
export async function probeStorage(): Promise<{ mode: 'blob' | 'file'; storage: StorageStatus; detail?: string }> {
  if (!onBlob) {
    try {
      await fs.access(USERS_FILE);
    } catch {
      // A fresh checkout has no users file yet; the disk is still writable.
    }
    return { mode: 'file', storage: 'ok' };
  }
  try {
    await head(PROBE_KEY, { token: BLOB_TOKEN });
    return { mode: 'blob', storage: 'ok' };
  } catch (error) {
    if (error instanceof BlobNotFoundError) return { mode: 'blob', storage: 'ok' };
    const failure = classify(error);
    return {
      mode: 'blob',
      storage: failure === 'suspended' ? 'suspended' : 'unreachable',
      detail: error instanceof Error ? error.message : String(error)
    };
  }
}

export async function appendEvent(event: IncomingEvent): Promise<void> {
  // Hosted runs have no writable disk, and the event log has no reader — it is
  // a local dev artefact for inspecting the funnel.
  if (onBlob) return;
  const record = { ts: Date.now(), ...event };
  await fs.mkdir(path.dirname(EVENTS_FILE), { recursive: true });
  await fs.appendFile(EVENTS_FILE, JSON.stringify(record) + '\n');
}
