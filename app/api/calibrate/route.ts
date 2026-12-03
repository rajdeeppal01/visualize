import { NextRequest, NextResponse } from 'next/server';
import { settle } from '@/lib/api/storage';
import { resolveRequestIdentity } from '@/lib/feed/auth';
import { appendEvent, mutateUser, type IncomingEvent } from '@/lib/feed/store';
import { applyEvent } from '@/lib/feed/state';
import { buildProfile } from '@/lib/feed/rank';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let body: { uid?: string; pinIds?: string[]; skip?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { uid } = resolveRequestIdentity(request, body.uid);
  if (!uid || uid.length > 80) return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });

  const pinIds = Array.from(new Set(body.pinIds ?? [])).slice(0, 12);
  if (!body.skip && pinIds.length < 3) {
    return NextResponse.json({ error: 'Pick at least three pins' }, { status: 400 });
  }

  const event: IncomingEvent = body.skip
    ? { uid, type: 'calibrate', meta: { skip: true } }
    : { uid, type: 'calibrate', meta: { pinIds } };

  const outcome = await settle(
    mutateUser(uid, (user) => {
      applyEvent(user, event, Date.now());
      return null;
    })
  );
  if (!outcome.ok) return outcome.response;

  await appendEvent(event);
  return NextResponse.json({ profile: buildProfile(outcome.value.user) });
}
