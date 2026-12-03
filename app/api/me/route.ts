import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestIdentity } from '@/lib/feed/auth';
import { readUser } from '@/lib/feed/store';
import { buildProfile } from '@/lib/feed/rank';
import { creatorMap, getPins, toPublicPin } from '@/lib/feed/data';
import type { FeedCreator, FeedItem } from '@/lib/feed/types';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { uid, account } = resolveRequestIdentity(request, request.nextUrl.searchParams.get('uid'));
  if (!uid || uid.length > 80) return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });
  const { user, storage } = await readUser(uid);

  const pins = getPins();
  const pinsById = new Map(pins.map((pin) => [pin.id, pin]));
  const creators = creatorMap();
  const followed = new Set(user.follows);

  const savedItems: FeedItem[] = [...user.saves]
    .sort((a, b) => b.ts - a.ts)
    .flatMap((save) => {
      const pin = pinsById.get(save.pinId);
      const creator = pin ? creators.get(pin.creatorId) : null;
      if (!pin || !creator) return [];
      const feedCreator: FeedCreator = { ...creator, followed: followed.has(creator.id) };
      return [
        {
          pin: toPublicPin(pin),
          creator: feedCreator,
          reason: { code: 'visual', label: 'Saved by you', semantic: false },
          source: 'visual',
          seen: false,
          score: 0
        }
      ];
    });

  return NextResponse.json({
    storage,
    account,
    profile: buildProfile(user),
    calibrationSkipped: user.calibrationSkipped,
    follows: user.follows,
    savedPinIds: user.saves.map((save) => save.pinId),
    savedItems,
    followingCreators: [...creators.values()]
      .filter((creator) => followed.has(creator.id))
      .map((creator) => ({
        id: creator.id,
        name: creator.name,
        handle: creator.handle,
        hue: creator.hue,
        followers: creator.followers
      }))
  });
}
