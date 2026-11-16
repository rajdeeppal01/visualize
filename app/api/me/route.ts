import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/feed/store';
import { buildProfile } from '@/lib/feed/rank';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const uid = (request.nextUrl.searchParams.get('uid') ?? '').trim();
  if (!uid || uid.length > 80) return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });
  const user = await getUser(uid);
  return NextResponse.json({
    profile: buildProfile(user),
    calibrationSkipped: user.calibrationSkipped,
    follows: user.follows,
    savedPinIds: user.saves.map((save) => save.pinId)
  });
}
