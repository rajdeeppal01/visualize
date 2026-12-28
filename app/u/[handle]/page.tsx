import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { SESSION_COOKIE, normalizeHandle, verifySessionToken } from '@/lib/feed/auth';
import { getUserProfilePageData } from '@/lib/feed/user-profile';
import UserProfileView from '@/components/UserProfileView';

export const dynamic = 'force-dynamic';

export async function generateMetadata(context: {
  params: Promise<{ handle: string }>;
}): Promise<Metadata> {
  const { handle } = await context.params;
  const data = await getUserProfilePageData(handle);
  if (!data) return { title: 'Profile not found — Visualize' };
  return {
    title: `${data.account.displayName} (@${data.account.handle}) — Visualize`,
    description:
      data.account.bio ||
      `${data.account.displayName}'s visual taste and uploads on Visualize.`
  };
}

export default async function UserProfilePage(context: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await context.params;
  const cookieStore = await cookies();
  const session = verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value);
  const isOwner = Boolean(session && session.handle.toLowerCase() === normalizeHandle(handle));
  const data = await getUserProfilePageData(handle, { includeSaved: isOwner });
  if (!data) notFound();

  return (
    <UserProfileView
      initialUser={data.account}
      isOwner={isOwner}
      profile={data.profile}
      initialSavedItems={data.savedItems}
      initialUploadedItems={data.uploadedItems}
    />
  );
}
