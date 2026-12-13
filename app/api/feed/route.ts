import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestIdentity } from '@/lib/feed/auth';
import { listUploadedPins, readUser } from '@/lib/feed/store';
import { rankFeed } from '@/lib/feed/rank';
import { DEFAULT_TUNE, type TuneState } from '@/lib/feed/types';
import { clamp } from '@/lib/feed/util';

export const dynamic = 'force-dynamic';

function numberParam(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number.parseFloat(value ?? '');
  if (!Number.isFinite(parsed)) return fallback;
  return clamp(parsed, min, max);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const { uid } = resolveRequestIdentity(request, params.get('uid'));
  if (!uid || uid.length > 80) {
    return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });
  }

  const tune: TuneState = {
    ...DEFAULT_TUNE,
    interest: numberParam(params.get('interest'), 1, 0, 2),
    following: numberParam(params.get('following'), 1, 0, 2),
    fresh: numberParam(params.get('fresh'), 1, 0, 2),
    surprise: numberParam(params.get('surprise'), 1, 0, 2),
    diversity: numberParam(params.get('diversity'), 1, 0, 2),
    includeSeen: params.get('includeSeen') === 'true'
  };

  const cursor = Math.max(0, Number.parseInt(params.get('cursor') ?? '0', 10) || 0);
  const limit = clamp(Number.parseInt(params.get('limit') ?? '24', 10) || 24, 4, 48);
  const mode = params.get('mode') === 'following' ? 'following' : 'discover';
  const q = (params.get('q') ?? '').slice(0, 80);
  const topic = params.get('topic');
  const exclude = (params.get('exclude') ?? '').split(',').filter(Boolean).slice(0, 1200);

  // SPEC §6 puts a 250ms server-side budget on this call, so the route reports
  // its own time instead of leaving the suite to guess it from a round trip.
  // Read and rank together, because both are the feed's work.
  const started = performance.now();
  const [{ user }, uploads] = await Promise.all([readUser(uid), listUploadedPins()]);
  user.sessionId = params.get('sid') ?? user.sessionId;

  const extraPins = uploads.map((u) => u.pin);
  const extraCreators = uploads.map((u) => u.creator);
  const response = rankFeed({ user, cursor, limit, tune, q, topic, mode, exclude, extraPins, extraCreators });
  return NextResponse.json(response, {
    headers: { 'cache-control': 'no-store', 'server-timing': `feed;dur=${(performance.now() - started).toFixed(1)}` }
  });
}
