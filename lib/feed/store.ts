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

type UsersFile = Record<string, UserRecord>;

let writeChain: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => undefined);
  return run;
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

export async function getUser(uid: string): Promise<UserRecord> {
  const users = await readUsers();
  return users[uid] ?? newUser(uid);
}

export function mutateUser<T>(
  uid: string,
  mutate: (user: UserRecord) => T
): Promise<{ user: UserRecord; result: T }> {
  return enqueue(async () => {
    const users = await readUsers();
    const user = users[uid] ?? newUser(uid);
    const result = mutate(user);
    user.updatedAt = Date.now();
    users[uid] = user;
    await writeUsers(users);
    return { user, result };
  });
}

export async function resetUser(uid: string): Promise<void> {
  await enqueue(async () => {
    const users = await readUsers();
    delete users[uid];
    await writeUsers(users);
  });
}

export async function appendEvent(event: IncomingEvent): Promise<void> {
  const record = { ts: Date.now(), ...event };
  await fs.mkdir(path.dirname(EVENTS_FILE), { recursive: true });
  await fs.appendFile(EVENTS_FILE, JSON.stringify(record) + '\n');
}

export async function logImpressions(uid: string, sessionId: string, pinIds: string[], surface: string): Promise<void> {
  if (!pinIds.length) return;
  const now = Date.now();
  await mutateUser(uid, (user) => {
    user.sessionId = sessionId || user.sessionId;
    for (const pinId of pinIds) user.seen[pinId] = now;
    return null;
  });
  await Promise.all(
    pinIds.map((pinId) =>
      appendEvent({ uid, sessionId, type: 'impression', pinId, surface: surface as IncomingEvent['surface'] })
    )
  );
}
