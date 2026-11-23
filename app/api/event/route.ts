import { NextRequest, NextResponse } from 'next/server';
import { settle } from '@/lib/api/storage';
import { appendEvent, mutateUser, type IncomingEvent } from '@/lib/feed/store';
import { applyEvent } from '@/lib/feed/state';

export const dynamic = 'force-dynamic';

// Observation events only. Anything that states a preference arrives through
// its own route, which folds it into the visitor and logs it in one step.
const ALLOWED = new Set<IncomingEvent['type']>(['impression', 'open', 'close', 'dwell', 'search', 'tune']);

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

  const outcome = await settle(
    mutateUser(body.uid, (user) => {
      applyEvent(user, body, Date.now());
      return null;
    })
  );
  if (!outcome.ok) return outcome.response;

  await appendEvent(body);
  return NextResponse.json({ ok: true });
}
