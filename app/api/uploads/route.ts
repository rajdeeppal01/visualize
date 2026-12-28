import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, toPublicAccount } from '@/lib/feed/auth';
import { toPublicPin } from '@/lib/feed/data';
import {
  listUploadedPins,
  listUploadedPinsByHandle,
  readAccount,
  saveUploadedPin,
  StorageError,
  STORAGE_MESSAGES,
  type UploadedPinRecord
} from '@/lib/feed/store';
import { TOPICS } from '@/lib/feed/topics';
import type { Creator, FeedItem, StoredPin, TopicId } from '@/lib/feed/types';
import { processUploadImage } from '@/lib/feed/visual';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_UPLOADS_PER_ACCOUNT = 20;
const VALID_TOPICS = new Set<string>(TOPICS.map((t) => t.id));

function toFeedItem(record: UploadedPinRecord): FeedItem {
  return {
    pin: toPublicPin(record.pin),
    creator: { ...record.creator, followed: false },
    reason: { code: 'fresh', label: `Uploaded by @${record.ownerHandle}`, semantic: true },
    source: 'fresh',
    seen: false,
    score: 0
  };
}

export async function GET(request: NextRequest) {
  const handle = (request.nextUrl.searchParams.get('handle') ?? '').trim();
  const records = handle ? await listUploadedPinsByHandle(handle) : await listUploadedPins();
  return NextResponse.json(
    { items: records.map(toFeedItem) },
    { headers: { 'cache-control': 'no-store' } }
  );
}

export async function POST(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Sign in to upload pins.' }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart/form-data upload.' }, { status: 400 });
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Please choose an image file.' }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: 'Uploaded file is empty.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'Image must be 10 MB or smaller.' }, { status: 413 });
  }
  if (file.type && !/^image\/(jpeg|jpg|png|webp|avif|gif)$/i.test(file.type)) {
    return NextResponse.json({ error: 'Unsupported file type. Use JPEG, PNG, or WebP.' }, { status: 400 });
  }

  const title = String(form.get('title') ?? '').trim().slice(0, 80);
  if (title.length < 2) {
    return NextResponse.json({ error: 'Please add a short title (at least 2 characters).' }, { status: 400 });
  }

  const rawTopic = String(form.get('topic') ?? '').trim().toLowerCase();
  if (!VALID_TOPICS.has(rawTopic)) {
    return NextResponse.json({ error: 'Please select a valid topic.' }, { status: 400 });
  }
  const topic = rawTopic as TopicId;
  const description =
    String(form.get('description') ?? '').trim().slice(0, 200) || `Uploaded by @${session.handle}.`;

  const existingUploads = await listUploadedPinsByHandle(session.handle);
  if (existingUploads.length >= MAX_UPLOADS_PER_ACCOUNT) {
    return NextResponse.json(
      {
        error: `Upload limit reached (${MAX_UPLOADS_PER_ACCOUNT} pins per account). Remove an upload to publish another.`
      },
      { status: 409 }
    );
  }

  let processed;
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    processed = await processUploadImage(buffer);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not process image.' },
      { status: 400 }
    );
  }

  const freshAcc = await readAccount(session.handle)
    .then((rec) => (rec ? toPublicAccount(rec) : session))
    .catch(() => session);

  const pinId = 'u-' + crypto.randomBytes(6).toString('hex');
  const creatorId = `user:${freshAcc.handle}`;
  const creator: Creator = {
    id: creatorId,
    name: freshAcc.displayName,
    handle: freshAcc.handle,
    hue: freshAcc.hue,
    bio: freshAcc.bio || `Member on Visualize (@${freshAcc.handle}).`,
    followers: 1
  };

  const pin: StoredPin = {
    id: pinId,
    title,
    description,
    topic,
    styleTags: [...processed.palette, topic, 'community'],
    creatorId,
    creatorName: creator.name,
    creatorHandle: creator.handle,
    image: {
      base: `/api/uploads/${pinId}-`,
      widths: [480, 960],
      width: processed.width,
      height: processed.height,
      aspect: processed.aspect,
      dominant: processed.dominant,
      lqip: processed.lqip,
      dhash: processed.dhash,
      embedding: processed.embedding,
      family: null
    },
    createdAt: Date.now(),
    editorial: false,
    // Neutral Bayesian prior (5% save rate) so newly uploaded pins compete
    // fairly with seeded corpus items instead of starting at zero quality/trend.
    stats: { views: 100, saves: 5, likes: 8 }
  };

  const record: UploadedPinRecord = {
    pin,
    creator,
    ownerHandle: freshAcc.handle
  };

  try {
    await saveUploadedPin(record, processed.webp480, processed.webp960);
    return NextResponse.json({ item: toFeedItem(record) }, { status: 201 });
  } catch (error) {
    if (error instanceof StorageError) {
      return NextResponse.json(
        { error: STORAGE_MESSAGES[error.failure], code: `storage-${error.failure}` },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: 'Could not save uploaded pin.' }, { status: 500 });
  }
}
