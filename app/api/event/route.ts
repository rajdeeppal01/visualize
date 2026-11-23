import { NextRequest, NextResponse } from 'next/server';
import { settle } from '@/lib/api/storage';
import { appendEvent, mutateUser, type IncomingEvent } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

const ALLOWED = new Set<IncomingEvent['type']>([
  'impression',
  'open',
  'close',
  'dwell',
  'search',
  'tune',
  'calibrate'
]);

async function recordSeen(body: IncomingEvent): Promise<void> {
  if (body.type === 'impression' && body.pinId) {
    const now = Date.now();
    await mutateUser(body.uid, (user) => {
      if (body.sessionId) user.sessionId = body.sessionId;
      user.seen[body.pinId!] = now;
      return null;
    });
  }

  if (body.type === 'dwell' && body.pinId) {
    const ms = Math.max(0, Math.min(Number(body.dwellMs) || 0, 120000));
    if (ms >= 300) {
      await mutateUser(body.uid, (user) => {
        user.dwell.push({ pinId: body.pinId!, ms, ts: Date.now() });
        if (user.dwell.length > 400) user.dwell = user.dwell.slice(-400);
        user.seen[body.pinId!] = Date.now();
        return null;
      });
    }
  }

  if ((body.type === 'open' || body.type === 'close') && body.pinId) {
    await mutateUser(body.uid, (user) => {
      user.seen[body.pinId!] = Date.now();
      return null;
    });
  }
}

export async function POST(request: NextRequest) {
  let body: IncomingEvent;
  try {
    body = (await request.json()) as IncomingEvent;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  if (!body.uid || body.uid.length > 80) {
    return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });
  }
  if (!ALLOWED.has(body.type)) {
    return NextResponse.json({ error: 'Unsupported event type' }, { status: 400 });
  }

  const outcome = await settle(recordSeen(body));
  if (!outcome.ok) return outcome.response;

  await appendEvent(body);
  return NextResponse.json({ ok: true });
}
