import fs from 'node:fs';
import path from 'node:path';
import type { Creator, FeedItem, Pin, StoredPin, TopicId } from './types';
import { TOPIC_LABEL } from './topics';
import { buildInsight } from './insight';

interface PinsFile {
  generatedAt: number;
  pins: StoredPin[];
}

interface CreatorsFile {
  creators: Creator[];
}

interface CalibrationFile {
  pinIds: string[];
}

let pinsCache: StoredPin[] | null = null;
let creatorsCache: Creator[] | null = null;
let calibrationCache: string[] | null = null;

const dataPath = (file: string) => path.join(process.cwd(), 'data', file);

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(dataPath(file), 'utf8')) as T;
}

export function getPins(): StoredPin[] {
  if (!pinsCache) pinsCache = readJson<PinsFile>('pins.json').pins;
  return pinsCache;
}

export function getCreators(): Creator[] {
  if (!creatorsCache) creatorsCache = readJson<CreatorsFile>('creators.json').creators;
  return creatorsCache;
}

export function getCalibrationIds(): string[] {
  if (!calibrationCache) calibrationCache = readJson<CalibrationFile>('calibration.json').pinIds;
  return calibrationCache;
}

export function creatorMap(): Map<string, Creator> {
  return new Map(getCreators().map((c) => [c.id, c]));
}

export function toPublicPin(pin: StoredPin): Pin {
  return {
    id: pin.id,
    title: pin.title,
    description: pin.description,
    topic: pin.topic,
    styleTags: pin.styleTags,
    creatorId: pin.creatorId,
    creatorName: pin.creatorName,
    creatorHandle: pin.creatorHandle,
    createdAt: pin.createdAt,
    editorial: pin.editorial,
    image: {
      base: pin.image.base,
      widths: pin.image.widths,
      width: pin.image.width,
      height: pin.image.height,
      aspect: pin.image.aspect,
      dominant: pin.image.dominant,
      lqip: pin.image.lqip
    },
    insight: buildInsight(pin.image),
    stats: pin.stats
  };
}

export interface MakerTopicSummary {
  topic: TopicId;
  label: string;
  count: number;
}

export interface MakerPageData {
  creator: Creator;
  topics: MakerTopicSummary[];
  items: FeedItem[];
}

export function findCreator(handleOrId: string): Creator | null {
  const needle = handleOrId.trim().toLowerCase();
  if (!needle) return null;
  return (
    getCreators().find((c) => c.handle.toLowerCase() === needle || c.id.toLowerCase() === needle) ?? null
  );
}

export function getMakerPageData(handleOrId: string): MakerPageData | null {
  const creator = findCreator(handleOrId);
  if (!creator) return null;

  const seenFamilies = new Set<string>();
  const makerPins = getPins()
    .filter((pin) => pin.creatorId === creator.id)
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter((pin) => {
      if (!pin.image.family) return true;
      if (seenFamilies.has(pin.image.family)) return false;
      seenFamilies.add(pin.image.family);
      return true;
    });

  const topicCounts = new Map<TopicId, number>();
  for (const pin of makerPins) {
    topicCounts.set(pin.topic, (topicCounts.get(pin.topic) ?? 0) + 1);
  }
  const topics: MakerTopicSummary[] = [...topicCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([topic, count]) => ({
      topic,
      label: TOPIC_LABEL[topic] ?? topic,
      count
    }));

  const items: FeedItem[] = makerPins.map((pin) => ({
    pin: toPublicPin(pin),
    creator: { ...creator, followed: false },
    reason: { code: 'following', label: `By ${creator.name}`, semantic: true },
    source: 'following',
    seen: false,
    score: 1
  }));

  return { creator, topics, items };
}
