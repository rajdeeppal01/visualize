import { NextRequest, NextResponse } from 'next/server';
import { clientIp, rateLimit } from '@/lib/api/rate-limit';
import {
  createAccountUid,
  defaultHueForHandle,
  hashPassword,
  normalizeHandle,
  setSessionCookie,
  toPublicAccount,
  validateHandle,
  validatePassword
} from '@/lib/feed/auth';
import { cloneUserRecord, createAccount, StorageError, STORAGE_MESSAGES } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let body: { handle?: string; password?: string; displayName?: string; anonymousUid?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const handle = normalizeHandle(String(body.handle ?? ''));
  const handleErr = validateHandle(handle);
  if (handleErr) return NextResponse.json({ error: handleErr }, { status: 400 });

  const password = String(body.password ?? '');
  const passErr = validatePassword(password);
  if (passErr) return NextResponse.json({ error: passErr }, { status: 400 });

  const displayName = String(body.displayName ?? '').trim().slice(0, 40) || handle;
  const limit = rateLimit(`register:${clientIp(request)}`, 10, 60 * 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'Too many sign-up attempts. Try again later.' },
      { status: 429, headers: { 'retry-after': String(limit.retryAfterSec) } }
    );
  }
  const uid = createAccountUid();
  const hue = defaultHueForHandle(handle);
  const { salt, passwordHash } = await hashPassword(password);

  try {
    const created = await createAccount({
      handle,
      displayName,
      bio: '',
      hue,
      uid,
      salt,
      passwordHash,
      createdAt: Date.now()
    });
    if (!created) {
      return NextResponse.json({ error: `Handle @${handle} is already taken.` }, { status: 409 });
    }

    const anonymousUid = String(body.anonymousUid ?? '').trim();
    if (anonymousUid && anonymousUid.length <= 80 && !anonymousUid.startsWith('acct-')) {
      await cloneUserRecord(anonymousUid, uid).catch(() => undefined);
    }

    const account = toPublicAccount({ handle, displayName, bio: '', hue, uid });
    const response = NextResponse.json({ account }, { status: 201 });
    setSessionCookie(response, account);
    return response;
  } catch (error) {
    if (error instanceof StorageError) {
      return NextResponse.json(
        { error: STORAGE_MESSAGES[error.failure], code: `storage-${error.failure}` },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: 'Could not create account.' }, { status: 500 });
  }
}
