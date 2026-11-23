import { NextRequest, NextResponse } from 'next/server';
import { settle } from '@/lib/api/storage';
import { getPins, creatorMap } from '@/lib/feed/data';
import { appendEvent, mutateUser } from '@/lib/feed/store';
import { buildProfile } from '@/lib/feed/rank';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let body: { uid?: string; pinIds?: string[]; skip?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const uid = (body.uid ?? '').trim();
  if (!uid || uid.length > 80) return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });

  if (body.skip) {
    const outcome = await settle(
      mutateUser(uid, (user) => {
        user.calibrationSkipped = true;
        return null;
      })
    );
    if (!outcome.ok) return outcome.response;
    return NextResponse.json({ profile: buildProfile(outcome.value.user) });
  }

  const pinIds = Array.from(new Set(body.pinIds ?? [])).slice(0, 12);
  if (pinIds.length < 3) {
    return NextResponse.json({ error: 'Pick at least three pins' }, { status: 400 });
  }

  const pins = new Map(getPins().map((pin) => [pin.id, pin]));
  const creators = creatorMap();

  const outcome = await settle(
    mutateUser(uid, (user) => {
      user.calibration = pinIds;
      user.calibrationSkipped = false;
      for (const pinId of pinIds) {
        const pin = pins.get(pinId);
        if (pin && creators.has(pin.creatorId) && !user.follows.includes(pin.creatorId)) {
          user.follows.push(pin.creatorId);
        }
      }
      user.follows = user.follows.slice(0, 8);
      return null;
    })
  );
  if (!outcome.ok) return outcome.response;

  await appendEvent({ uid, type: 'calibrate', meta: { pinIds } });
  return NextResponse.json({ profile: buildProfile(outcome.value.user) });
}
