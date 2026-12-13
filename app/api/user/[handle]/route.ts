import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/feed/auth';
import { getUserProfilePageData } from '@/lib/feed/user-profile';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ handle: string }> }
) {
  const { handle } = await context.params;
  const data = await getUserProfilePageData(handle);
  if (!data) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  const session = getSessionFromRequest(request);
  const isOwner = Boolean(session && session.handle.toLowerCase() === data.account.handle.toLowerCase());

  return NextResponse.json(
    {
      user: data.account,
      isOwner,
      profile: data.profile,
      savedItems: data.savedItems,
      uploadedItems: data.uploadedItems,
      followingCreators: data.followingCreators
    },
    { headers: { 'cache-control': 'no-store' } }
  );
}
