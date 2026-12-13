import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, setSessionCookie, toPublicAccount } from '@/lib/feed/auth';
import { StorageError, STORAGE_MESSAGES, updateAccount } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

export async function PATCH(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Sign in to edit your profile.' }, { status: 401 });
  }

  let body: { displayName?: string; bio?: string; hue?: number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const patch: { displayName?: string; bio?: string; hue?: number } = {};
  if (typeof body.displayName === 'string') {
    const trimmed = body.displayName.trim().slice(0, 40);
    if (!trimmed) return NextResponse.json({ error: 'Display name cannot be empty.' }, { status: 400 });
    patch.displayName = trimmed;
  }
  if (typeof body.bio === 'string') {
    patch.bio = body.bio.trim().slice(0, 180);
  }
  if (typeof body.hue === 'number' && Number.isFinite(body.hue)) {
    patch.hue = ((Math.round(body.hue) % 360) + 360) % 360;
  }

  try {
    const updated = await updateAccount(session.handle, patch);
    if (!updated) {
      return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
    }
    const account = toPublicAccount(updated);
    const response = NextResponse.json({ account });
    setSessionCookie(response, account);
    return response;
  } catch (error) {
    if (error instanceof StorageError) {
      return NextResponse.json(
        { error: STORAGE_MESSAGES[error.failure], code: `storage-${error.failure}` },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: 'Could not update profile.' }, { status: 500 });
  }
}
