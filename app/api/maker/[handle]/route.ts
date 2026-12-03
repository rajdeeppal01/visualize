import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestIdentity } from '@/lib/feed/auth';
import { getMakerPageData } from '@/lib/feed/data';
import { readUser } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ handle: string }> }
) {
  const { handle } = await context.params;
  const data = getMakerPageData(handle);
  if (!data) {
    return NextResponse.json({ error: 'Maker not found' }, { status: 404 });
  }

  const { uid } = resolveRequestIdentity(request, request.nextUrl.searchParams.get('uid'));
  let following = false;
  let savedIds: string[] = [];

  if (uid && uid.length <= 80) {
    try {
      const { user } = await readUser(uid);
      following = user.follows.includes(data.creator.id);
      const pinIds = new Set(data.items.map((item) => item.pin.id));
      savedIds = user.saves.map((save) => save.pinId).filter((id) => pinIds.has(id));
    } catch {
      // Fall back to anonymous maker view if storage is unreachable.
    }
  }

  const items = data.items.map((item) => ({
    ...item,
    creator: { ...item.creator, followed: following }
  }));

  return NextResponse.json(
    {
      creator: { ...data.creator, followed: following },
      topics: data.topics,
      items,
      savedIds
    },
    { headers: { 'cache-control': 'no-store' } }
  );
}
