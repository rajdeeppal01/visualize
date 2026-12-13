import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/feed/auth';
import { deleteUploadedPin, readUploadedMedia } from '@/lib/feed/store';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ file: string }> }
) {
  const { file } = await context.params;
  const match = /^(u-[a-z0-9]+)-(480|960)\.webp$/i.exec(file);
  if (!match) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const pinId = match[1];
  const width = Number(match[2]) as 480 | 960;
  const bytes = await readUploadedMedia(pinId, width);
  if (!bytes) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': 'image/webp',
      'cache-control': 'public, max-age=31536000, immutable'
    }
  });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ file: string }> }
) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Sign in to delete uploads.' }, { status: 401 });
  }
  const { file } = await context.params;
  const deleted = await deleteUploadedPin(file, session.handle);
  if (!deleted) {
    return NextResponse.json({ error: 'Upload not found.' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
