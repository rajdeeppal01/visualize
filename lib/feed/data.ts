import fs from 'node:fs';
import path from 'node:path';
import type { Creator, Pin, StoredPin } from './types';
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
