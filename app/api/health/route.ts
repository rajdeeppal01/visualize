import { NextResponse } from 'next/server';
import { probeStorage } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  const storage = await probeStorage();
  return NextResponse.json({ ok: storage.storage === 'ok', ...storage });
}
