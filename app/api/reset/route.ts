import { NextRequest, NextResponse } from 'next/server';
import { settle } from '@/lib/api/storage';
import { resetUser } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let body: { uid?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const uid = (body.uid ?? '').trim();
  if (!uid || uid.length > 80) return NextResponse.json({ error: 'A valid uid is required' }, { status: 400 });
  const outcome = await settle(resetUser(uid));
  if (!outcome.ok) return outcome.response;
  return NextResponse.json({ ok: true });
}
