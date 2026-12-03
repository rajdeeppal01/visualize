import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle, setSessionCookie, verifyPassword } from '@/lib/feed/auth';
import { readAccount, StorageError, STORAGE_MESSAGES } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let body: { handle?: string; password?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const handle = normalizeHandle(String(body.handle ?? ''));
  const password = String(body.password ?? '');
  if (!handle || !password) {
    return NextResponse.json({ error: 'Handle and password are required.' }, { status: 400 });
  }

  try {
    const record = await readAccount(handle);
    if (!record || !verifyPassword(password, record.salt, record.passwordHash)) {
      return NextResponse.json({ error: 'Incorrect handle or password.' }, { status: 401 });
    }

    const account = { handle: record.handle, displayName: record.displayName, uid: record.uid };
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
    return NextResponse.json({ error: 'Could not sign in.' }, { status: 500 });
  }
}
