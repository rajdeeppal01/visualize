export type TopicId =
  | 'interiors'
  | 'architecture'
  | 'ceramics'
  | 'objects'
  | 'botanicals'
  | 'art'
  | 'fashion'
  | 'portraits'
  | 'food'
  | 'ritual'
  | 'travel'
  | 'landscapes'
  | 'water'
  | 'desert'
  | 'night'
  | 'street'
  | 'wildlife'
  | 'workspace'
  | 'autos'
  | 'music'
  | 'sports'
  | 'makeup'
  | 'pets'
  | 'gardens'
  | 'books'
  | 'winter'
  | 'drinks'
  | 'jewelry'
  | 'wallpapers'
  | 'tattoos'
  | 'weddings'
  | 'crafts';

export type SourceId =
  | 'interest'
  | 'visual'
  | 'following'
  | 'fresh'
  | 'trending'
  | 'editorial'
  | 'exploration'
  | 'calibration'
  | 'search';

export interface PublicImage {
  base: string;
  widths: number[];
  width: number;
  height: number;
  aspect: number;
  dominant: string;
  lqip: string;
}

export interface PinInsight {
  dominantName: string;
  colorA: string;
  colorB: string | null;
  warmth: 'warm' | 'cool' | 'neutral';
  light: 'low-key' | 'moody' | 'balanced' | 'airy' | 'high-key';
  contrast: 'flat' | 'balanced' | 'punchy';
  detail: 'centered' | 'spread';
  focus: 'top' | 'upper' | 'lower' | 'bottom';
  harmony: 'analogous' | 'near' | 'split' | 'opposite' | 'single';
}

export interface StoredImage extends PublicImage {
  dhash: string;
  embedding: number[];
  family: string | null;
}

export interface BasePin {
  id: string;
  title: string;
  description: string;
  topic: TopicId;
  styleTags: string[];
  creatorId: string;
  creatorName: string;
  creatorHandle: string;
  createdAt: number;
  editorial?: boolean;
  stats: { views: number; saves: number; likes: number };
}

export interface Pin extends BasePin {
  image: PublicImage;
  insight: PinInsight;
}

export interface StoredPin extends BasePin {
  image: StoredImage;
}

export interface Creator {
  id: string;
  name: string;
  handle: string;
  hue: number;
  bio: string;
  followers: number;
}

export interface FeedCreator extends Creator {
  followed: boolean;
}

export interface Reason {
  code: SourceId;
  label: string;
  semantic: boolean;
}

export interface FeedItem {
  pin: Pin;
  creator: FeedCreator;
  reason: Reason;
  source: SourceId;
  seen: boolean;
  score: number;
}

export interface ContractStats {
  followPct: number;
  freshPct: number;
  maxPerCreator: number;
  maxTopicPct: number;
  explorationPct: number;
  semanticPct: number;
  duplicatesOnPage: number;
  scoped: boolean;
  pass: boolean;
  notes: string[];
}

export interface FeedMeta {
  nextCursor: string | null;
  total: number;
  sourceMix: Record<string, number>;
  contract: ContractStats;
}

export interface ProfileSummary {
  readiness: number;
  topTopics: { topic: TopicId; label: string; weight: number }[];
  follows: number;
  saves: number;
  calibrated: boolean;
}

export interface FeedResponse {
  items: FeedItem[];
  meta: FeedMeta;
  profile: ProfileSummary;
}

export interface TuneState {
  interest: number;
  following: number;
  fresh: number;
  surprise: number;
  diversity: number;
  includeSeen: boolean;
}

export const DEFAULT_TUNE: TuneState = {
  interest: 1,
  following: 1,
  fresh: 1,
  surprise: 1,
  diversity: 1,
  includeSeen: false
};

export interface SimilarResponse {
  pin: Pin;
  creator: FeedCreator;
  items: { pin: Pin; creator: FeedCreator }[];
}
