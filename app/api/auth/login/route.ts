import { NextRequest, NextResponse } from 'next/server';
import { clientIp, rateLimit } from '@/lib/api/rate-limit';
import { normalizeHandle, setSessionCookie, toPublicAccount, verifyPassword } from '@/lib/feed/auth';
import { readAccount, StorageError, STORAGE_MESSAGES } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

const WINDOW_MS = 15 * 60_000;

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

  const ip = clientIp(request);
  const perHandle = rateLimit(`login:${ip}:${handle}`, 10, WINDOW_MS);
  const perIp = rateLimit(`login-ip:${ip}`, 50, WINDOW_MS);
  if (!perHandle.ok || !perIp.ok) {
    const retryAfterSec = Math.max(perHandle.ok ? 1 : perHandle.retryAfterSec, perIp.ok ? 1 : perIp.retryAfterSec);
    return NextResponse.json(
      { error: 'Too many sign-in attempts. Try again later.' },
      { status: 429, headers: { 'retry-after': String(retryAfterSec) } }
    );
  }

  try {
    const record = await readAccount(handle);
    if (!record || !(await verifyPassword(password, record.salt, record.passwordHash))) {
      return NextResponse.json({ error: 'Incorrect handle or password.' }, { status: 401 });
    }

    const account = toPublicAccount(record);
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
