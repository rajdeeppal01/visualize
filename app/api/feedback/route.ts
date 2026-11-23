import { NextRequest, NextResponse } from 'next/server';
import { settle } from '@/lib/api/storage';
import { getPins } from '@/lib/feed/data';
import { appendEvent, mutateUser, type UserRecord } from '@/lib/feed/store';
import { buildProfile } from '@/lib/feed/rank';
import type { TopicId } from '@/lib/feed/types';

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

export async function POST(request: NextRequest) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const uid = (body.uid ?? '').trim();
  const action = body.action;
  if (!uid || uid.length > 80) return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });
  if (!action) return NextResponse.json({ error: 'An action is required' }, { status: 400 });

  const pins = new Map(getPins().map((pin) => [pin.id, pin]));
  const pin = body.pinId ? pins.get(body.pinId) : undefined;

  const apply = (user: UserRecord) => {
    const now = Date.now();
    const markHidden = (key: string) => {
      user.hiddenAt = { ...(user.hiddenAt ?? {}), [key]: now };
    };
    switch (action) {
      case 'save':
        if (body.pinId && !user.saves.some((s) => s.pinId === body.pinId)) {
          user.saves.push({ pinId: body.pinId, ts: now });
        }
        if (body.pinId) {
          user.hiddenPins = user.hiddenPins.filter((id) => id !== body.pinId);
          if (user.hiddenAt) delete user.hiddenAt[`pin:${body.pinId}`];
          const saved = pins.get(body.pinId);
          if (saved?.image.family) {
            user.hiddenFamilies = (user.hiddenFamilies ?? []).filter((family) => family !== saved.image.family);
            if (user.hiddenAt) delete user.hiddenAt[`family:${saved.image.family}`];
          }
        }
        break;
      case 'unsave':
        if (body.pinId) user.saves = user.saves.filter((s) => s.pinId !== body.pinId);
        break;
      case 'more':
        if (body.pinId) {
          if (!user.saves.some((s) => s.pinId === body.pinId)) {
            user.saves.push({ pinId: body.pinId, ts: now });
          }
          user.dwell.push({ pinId: body.pinId, ms: 4200, ts: now });
          if (user.dwell.length > 400) user.dwell = user.dwell.slice(-400);
        }
        break;
      case 'less':
        if (body.pinId) {
          user.hiddenPins = Array.from(new Set([...user.hiddenPins, body.pinId]));
          markHidden(`pin:${body.pinId}`);
          user.saves = user.saves.filter((s) => s.pinId !== body.pinId);
        }
        break;
      case 'hide':
        if (pin) {
          if (body.scope === 'creator') {
            user.hiddenCreators = Array.from(new Set([...user.hiddenCreators, pin.creatorId]));
            markHidden(`creator:${pin.creatorId}`);
          } else if (body.scope === 'topic') {
            user.hiddenTopics = Array.from(new Set([...user.hiddenTopics, pin.topic as TopicId]));
            markHidden(`topic:${pin.topic}`);
          } else {
            user.hiddenPins = Array.from(new Set([...user.hiddenPins, pin.id]));
            markHidden(`pin:${pin.id}`);
            if (pin.image.family) {
              user.hiddenFamilies = Array.from(new Set([...(user.hiddenFamilies ?? []), pin.image.family]));
              markHidden(`family:${pin.image.family}`);
            }
          }
        }
        if (body.scope === 'creator' && body.creatorId) {
          user.hiddenCreators = Array.from(new Set([...user.hiddenCreators, body.creatorId]));
          markHidden(`creator:${body.creatorId}`);
        }
        break;
      case 'follow':
        if (body.creatorId) user.follows = Array.from(new Set([...user.follows, body.creatorId]));
        break;
      case 'unfollow':
        if (body.creatorId) user.follows = user.follows.filter((id) => id !== body.creatorId);
        break;
    }
    if (body.pinId) {
      user.feedback.push({ pinId: body.pinId, action: action as Exclude<Action, 'follow' | 'unfollow'>, reason: body.reason, ts: now });
      if (user.feedback.length > 300) user.feedback = user.feedback.slice(-300);
    }
  };

  const outcome = await settle(
    mutateUser(uid, (user) => {
      apply(user);
      return null;
    })
  );
  if (!outcome.ok) return outcome.response;

  await appendEvent({
    uid,
    type:
      action === 'save' ? 'save'
      : action === 'unsave' ? 'unsave'
      : action === 'hide' ? 'hide'
      : action === 'more' ? 'more_like'
      : action === 'less' ? 'less_like'
      : 'tune',
    pinId: body.pinId,
    meta: { action, scope: body.scope, creatorId: body.creatorId, reason: body.reason }
  });

  return NextResponse.json({ ok: true, profile: buildProfile(outcome.value.user) });
}
