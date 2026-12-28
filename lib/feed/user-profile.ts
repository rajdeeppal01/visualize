import { normalizeHandle, toPublicAccount, type PublicAccount } from './auth';
import { creatorMap, getPins, toPublicPin } from './data';
import { buildProfile } from './rank';
import { listUploadedPins, readAccount, readUser } from './store';
import type { Creator, FeedCreator, FeedItem, ProfileSummary } from './types';

export interface UserProfilePageData {
  account: Omit<PublicAccount, 'uid'> & { createdAt: number };
  profile: ProfileSummary;
  savedItems: FeedItem[];
  uploadedItems: FeedItem[];
  followingCreators: Creator[];
}

export async function getUserProfilePageData(
  rawHandle: string,
  options: { includeSaved?: boolean } = {}
): Promise<UserProfilePageData | null> {
  const handle = normalizeHandle(rawHandle);
  if (!handle) return null;
  const record = await readAccount(handle);
  if (!record) return null;

  const [{ user }, uploads] = await Promise.all([readUser(record.uid), listUploadedPins()]);
  const pins = [...uploads.map((u) => u.pin), ...getPins()];
  const pinsById = new Map(pins.map((pin) => [pin.id, pin]));
  const creators = creatorMap();
  for (const u of uploads) creators.set(u.creator.id, u.creator);
  const followed = new Set(user.follows);

  const uploadedItems: FeedItem[] = uploads
    .filter((u) => u.ownerHandle.toLowerCase() === handle)
    .map((u) => ({
      pin: toPublicPin(u.pin),
      creator: { ...u.creator, followed: followed.has(u.creator.id) },
      reason: { code: 'fresh', label: `Uploaded by @${record.handle}`, semantic: true },
      source: 'fresh',
      seen: false,
      score: 0
    }));

  // Saved pins are private to the account holder; only the owner path asks for them.
  const savedItems: FeedItem[] = options.includeSaved
    ? [...user.saves]
        .sort((a, b) => b.ts - a.ts)
        .flatMap((save) => {
          const pin = pinsById.get(save.pinId);
          const creator = pin ? creators.get(pin.creatorId) : null;
          if (!pin || !creator) return [];
          const feedCreator: FeedCreator = { ...creator, followed: followed.has(creator.id) };
          return [
            {
              pin: toPublicPin(pin),
              creator: feedCreator,
              reason: { code: 'visual', label: `Saved by @${record.handle}`, semantic: false },
              source: 'visual',
              seen: false,
              score: 0
            }
          ];
        })
    : [];

  const followingCreators: Creator[] = [...creators.values()].filter((creator) => followed.has(creator.id));
  const pub = toPublicAccount(record);

  return {
    account: {
      handle: pub.handle,
      displayName: pub.displayName,
      bio: pub.bio,
      hue: pub.hue,
      createdAt: record.createdAt
    },
    profile: buildProfile(user),
    savedItems,
    uploadedItems,
    followingCreators
  };
}
