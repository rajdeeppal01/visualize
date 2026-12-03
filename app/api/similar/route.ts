import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestIdentity } from '@/lib/feed/auth';
import { readUser } from '@/lib/feed/store';
import { similarPins } from '@/lib/feed/rank';
import { getCreators, toPublicPin } from '@/lib/feed/data';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const { uid } = resolveRequestIdentity(request, params.get('uid'));
  const pinId = (params.get('pinId') ?? '').trim();
  const limit = Math.min(12, Math.max(3, Number.parseInt(params.get('limit') ?? '6', 10) || 6));
  if (!uid) return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });
  if (!pinId) return NextResponse.json({ error: 'pinId is required' }, { status: 400 });

  const { user } = await readUser(uid);
  const result = similarPins(pinId, limit, user);
  if (!result) return NextResponse.json({ error: 'Pin not found' }, { status: 404 });

  const creatorById = new Map(getCreators().map((c) => [c.id, c]));
  const followed = new Set(user.follows);
  return NextResponse.json({
    pin: result.pin,
    items: result.like.map((pin) => ({
      pin: toPublicPin(pin),
      creator: { ...creatorById.get(pin.creatorId)!, followed: followed.has(pin.creatorId) }
    }))
  });
}
