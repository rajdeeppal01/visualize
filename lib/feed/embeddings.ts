import fs from 'node:fs';
import path from 'node:path';
import type { StoredPin } from './types';

export interface ChannelBlend {
  style: number;
  clip: number;
}

// Style (96-d Lab/hue/luminance/edge) captures light, palette, and composition;
// CLIP ViT-B/32 (512-d) captures semantic content (objects, materials, subjects).
export const DEFAULT_EMBEDDING_BLEND: ChannelBlend = {
  style: 0.35,
  clip: 0.65
};

export interface DualEmbedding {
  style: Float32Array;
  clip: Float32Array | null;
}

export interface SimilarityBreakdown {
  blended: number;
  style: number;
  clip: number | null;
}

interface QuantizedVector {
  s: number;
  v: string;
}

interface ClipFile {
  model: string;
  dtype?: string;
  dim: number;
  encoding: 'int8-base64';
  generatedAt: number;
  vectors: Record<string, QuantizedVector>;
}

let clipLoaded = false;
let clipModel: string | null = null;
let clipDim = 0;
let clipMap = new Map<string, Float32Array>();
const pinEmbeddingCache = new Map<string, DualEmbedding>();

function l2NormalizeFloat32(vec: Float32Array): Float32Array | null {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum);
  if (norm < 1e-9) return null;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm;
  return out;
}

function decodeQuantized(entry: QuantizedVector): Float32Array {
  const buf = Buffer.from(entry.v, 'base64');
  const raw = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    // Int8 two's complement decoding
    const signed = buf[i] > 127 ? buf[i] - 256 : buf[i];
    raw[i] = signed * entry.s;
  }
  return l2NormalizeFloat32(raw) ?? raw;
}

function ensureClipLoaded(): void {
  if (clipLoaded) return;
  clipLoaded = true;
  const clipPath = path.join(process.cwd(), 'data', 'clip.json');
  try {
    const file = JSON.parse(fs.readFileSync(clipPath, 'utf8')) as ClipFile;
    clipModel = file.model ?? null;
    clipDim = file.dim ?? 0;
    const map = new Map<string, Float32Array>();
    for (const [pinId, entry] of Object.entries(file.vectors ?? {})) {
      if (entry && typeof entry.s === 'number' && typeof entry.v === 'string') {
        map.set(pinId, decodeQuantized(entry));
      }
    }
    clipMap = map;
  } catch {
    clipModel = null;
    clipDim = 0;
    clipMap = new Map();
  }
}

export function resetEmbeddingCache(): void {
  clipLoaded = false;
  clipModel = null;
  clipDim = 0;
  clipMap = new Map();
  pinEmbeddingCache.clear();
}

export function getClipMeta(): { available: boolean; model: string | null; dim: number; count: number } {
  ensureClipLoaded();
  return {
    available: clipMap.size > 0,
    model: clipModel,
    dim: clipDim,
    count: clipMap.size
  };
}

export function getPinEmbedding(pin: StoredPin): DualEmbedding {
  ensureClipLoaded();
  const cached = pinEmbeddingCache.get(pin.id);
  if (cached) return cached;

  const rawStyle = Float32Array.from(pin.image.embedding);
  const style = l2NormalizeFloat32(rawStyle) ?? rawStyle;
  const clip = clipMap.get(pin.id) ?? null;
  const dual: DualEmbedding = { style, clip };
  pinEmbeddingCache.set(pin.id, dual);
  return dual;
}

export function buildTasteEmbedding(entries: { pin: StoredPin; weight: number }[]): DualEmbedding | null {
  if (!entries.length) return null;
  ensureClipLoaded();

  const first = getPinEmbedding(entries[0].pin);
  const styleAcc = new Float32Array(first.style.length);
  let styleTotal = 0;

  let clipAcc: Float32Array | null = null;
  let clipTotal = 0;

  for (const { pin, weight } of entries) {
    if (weight <= 0) continue;
    const emb = getPinEmbedding(pin);
    styleTotal += weight;
    for (let i = 0; i < styleAcc.length; i++) styleAcc[i] += emb.style[i] * weight;

    if (emb.clip) {
      if (!clipAcc) clipAcc = new Float32Array(emb.clip.length);
      clipTotal += weight;
      for (let i = 0; i < clipAcc.length; i++) clipAcc[i] += emb.clip[i] * weight;
    }
  }

  if (styleTotal <= 0) return null;
  const style = l2NormalizeFloat32(styleAcc);
  if (!style) return null;

  const clip = clipAcc && clipTotal > 0 ? l2NormalizeFloat32(clipAcc) : null;
  return { style, clip };
}

function dot(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

export function similarityBreakdown(
  a: DualEmbedding,
  b: DualEmbedding,
  blend: ChannelBlend = DEFAULT_EMBEDDING_BLEND
): SimilarityBreakdown {
  const style = dot(a.style, b.style);
  if (a.clip && b.clip) {
    const clip = dot(a.clip, b.clip);
    const totalWeight = blend.style + blend.clip;
    const blended = totalWeight > 0 ? (blend.style * style + blend.clip * clip) / totalWeight : style;
    return { blended, style, clip };
  }
  return { blended: style, style, clip: null };
}

export function embeddingSimilarity(
  a: DualEmbedding,
  b: DualEmbedding,
  blend: ChannelBlend = DEFAULT_EMBEDDING_BLEND
): number {
  return similarityBreakdown(a, b, blend).blended;
}
