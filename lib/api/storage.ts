import { NextResponse } from 'next/server';
import { STORAGE_MESSAGES, StorageError } from '@/lib/feed/store';

/**
 * Turns a store refusal into a response the client can act on. Returns null for
 * anything else so the caller rethrows and Vercel still records a real error.
 */
export function storageFailure(error: unknown): NextResponse | null {
  if (!(error instanceof StorageError)) return null;
  return NextResponse.json(
    { error: STORAGE_MESSAGES[error.failure], code: `storage-${error.failure}` },
    { status: error.failure === 'conflict' ? 409 : 503 }
  );
}

/** Awaits a store write and converts a refusal into a response, leaving other errors to crash loudly. */
export async function settle<T>(task: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; response: NextResponse }> {
  try {
    return { ok: true, value: await task };
  } catch (error) {
    const response = storageFailure(error);
    if (response) return { ok: false, response };
    throw error;
  }
}
