import { NextResponse } from 'next/server';
import { calibrationPins } from '@/lib/feed/rank';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ items: calibrationPins() }, { headers: { 'cache-control': 'no-store' } });
}
