import { NextRequest, NextResponse } from 'next/server';
import { settle } from '@/lib/api/storage';
import { resolveRequestIdentity } from '@/lib/feed/auth';
import { appendEvent, mutateUser, type IncomingEvent } from '@/lib/feed/store';
import { applyEvent } from '@/lib/feed/state';
import { buildProfile } from '@/lib/feed/rank';

export const dynamic = 'force-dynamic';

type Action = 'save' | 'unsave' | 'hide' | 'more' | 'less' | 'follow' | 'unfollow';

interface Body {
  uid?: string;
  action?: Action;
  pinId?: string;
  creatorId?: string;
  scope?: 'pin' | 'creator' | 'topic';
  reason?: string;
}

const LOG_TYPE: Record<Action, IncomingEvent['type']> = {
  save: 'save',
  unsave: 'unsave',
  hide: 'hide',
  more: 'more_like',
  less: 'less_like',
  // Following a maker logged as a tune event, which made the history read like
  // a slider change. It is a claim about taste and is named as one.
  follow: 'follow',
  unfollow: 'unfollow'
};

export async function POST(request: NextRequest) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { uid } = resolveRequestIdentity(request, body.uid);
  const action = body.action;
  if (!uid || uid.length > 80) return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });
  if (!action || !(action in LOG_TYPE)) return NextResponse.json({ error: 'An action is required' }, { status: 400 });

  const now = Date.now();
  // One object folds into the visitor and lands in the log, so replaying the
  // log rebuilds this visitor exactly.
  const event: IncomingEvent = {
    uid,
    type: LOG_TYPE[action],
    pinId: body.pinId,
    meta: { action, scope: body.scope, creatorId: body.creatorId, reason: body.reason }
  };

  const outcome = await settle(
    mutateUser(uid, (user) => {
      applyEvent(user, event, now);
      return null;
    })
  );
  if (!outcome.ok) return outcome.response;

  await appendEvent(event);

  return NextResponse.json({ ok: true, profile: buildProfile(outcome.value.user) });
}
