import { NextResponse } from 'next/server';
import { getCreators, getPins, toPublicPin } from '@/lib/feed/data';
import { LANDING_PIN_ID, LANDING_REASON } from '@/lib/feed/landing';

export const dynamic = 'force-static';

export async function GET() {
  const pins = getPins();
  const pin =
    pins.find((candidate) => candidate.id === LANDING_PIN_ID) ??
    pins.find((candidate) => candidate.editorial && candidate.image.aspect < 0.85) ??
    pins[0];
  const creator = getCreators().find((candidate) => candidate.id === pin.creatorId);
  if (!creator) return NextResponse.json({ error: 'Landing pin unavailable' }, { status: 500 });

  return NextResponse.json({
    item: {
      pin: toPublicPin(pin),
      creator: { ...creator, followed: false },
      reason: { code: 'editorial', label: LANDING_REASON, semantic: true },
      source: 'editorial',
      seen: false,
      score: 1
    }
  });
}
