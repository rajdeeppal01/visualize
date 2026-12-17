// Offline CLIP semantic embedding generator for Visualize.
// Computes 512-d L2-normalized CLIP ViT-B/32 vision embeddings for every pin in
// data/pins.json using @huggingface/transformers (ONNX, quantized) and writes
// per-vector int8-quantized base64 records to data/clip.json (~600 KB total,
// <0.0005 cosine error vs float32).
//
// Usage:
//   npm run embed-clip
//   node scripts/embed-clip.mjs --model=Xenova/clip-vit-base-patch32
//
// Requires @huggingface/transformers (kept out of package.json so Vercel builds
// stay lightweight; install transiently with `npm install --no-save @huggingface/transformers`
// or set CLIP_TRANSFORMERS_PATH to a directory containing it).
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const PINS_PATH = path.join(ROOT, 'data', 'pins.json');
const OUT_PATH = path.join(ROOT, 'data', 'clip.json');
const PUBLIC_DIR = path.join(ROOT, 'public');

const modelArg = process.argv.find((a) => a.startsWith('--model='))?.slice('--model='.length);
const MODEL_ID = modelArg || 'Xenova/clip-vit-base-patch32';
const DTYPE = process.argv.find((a) => a.startsWith('--dtype='))?.slice('--dtype='.length) || 'q8';
const FORCE = process.argv.includes('--force');

async function loadTransformers() {
  const customDir = process.env.CLIP_TRANSFORMERS_PATH?.trim();
  if (customDir) {
    const req = createRequire(path.join(customDir, 'package.json'));
    const entry = req.resolve('@huggingface/transformers');
    return import(pathToFileURL(entry).href);
  }
  try {
    return await import('@huggingface/transformers');
  } catch {
    console.error(
      'Missing @huggingface/transformers.\n' +
        'Install transiently with `npm install --no-save @huggingface/transformers` or set CLIP_TRANSFORMERS_PATH.'
    );
    process.exit(1);
  }
}

function l2Normalize(vec) {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm;
  return out;
}

function quantizeInt8(vec) {
  let maxAbs = 0;
  for (let i = 0; i < vec.length; i++) {
    const a = Math.abs(vec[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs > 1e-9 ? maxAbs / 127 : 1;
  const bytes = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    bytes[i] = Math.max(-127, Math.min(127, Math.round(vec[i] / scale)));
  }
  return {
    s: Math.round(scale * 1e7) / 1e7,
    v: Buffer.from(bytes.buffer).toString('base64')
  };
}

const { AutoProcessor, CLIPVisionModelWithProjection, RawImage } = await loadTransformers();

const pinsFile = JSON.parse(await readFile(PINS_PATH, 'utf8'));
const pins = pinsFile.pins ?? [];

// Reuse existing vectors when model + dtype match (pass --force to recompute all).
const vectors = {};
let dim = 0;
if (!FORCE) {
  try {
    const prev = JSON.parse(await readFile(OUT_PATH, 'utf8'));
    if (prev?.model === MODEL_ID && prev?.dtype === DTYPE && prev?.vectors) {
      dim = prev.dim ?? 0;
      for (const pin of pins) {
        if (prev.vectors[pin.id]) vectors[pin.id] = prev.vectors[pin.id];
      }
    }
  } catch {
    // no existing clip.json
  }
}

// Deduplicate remaining pins by image base path so visual duplicates share one inference pass.
const byBase = new Map();
for (const pin of pins) {
  if (vectors[pin.id]) continue;
  const list = byBase.get(pin.image.base) ?? [];
  list.push(pin);
  byBase.set(pin.image.base, list);
}

const uniqueBases = [...byBase.keys()];
const reused = Object.keys(vectors).length;
if (uniqueBases.length === 0) {
  console.log(`All ${reused} pins already have ${MODEL_ID} embeddings in ${path.relative(ROOT, OUT_PATH)}.`);
  process.exit(0);
}

console.log(`Loading ${MODEL_ID} (${DTYPE}): reusing ${reused}, encoding ${uniqueBases.length} new images...`);

const processor = await AutoProcessor.from_pretrained(MODEL_ID);
const visionModel = await CLIPVisionModelWithProjection.from_pretrained(MODEL_ID, { dtype: DTYPE });

const started = Date.now();
let done = 0;

for (const base of uniqueBases) {
  const group = byBase.get(base);
  const sample = group[0];
  const width = sample.image.widths[0] ?? 480;
  const rel = `${base}${width}.webp`.replace(/^\/+/, '');
  const imgPath = path.join(PUBLIC_DIR, rel);

  const { data, info } = await sharp(imgPath)
    .removeAlpha()
    .toColorspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rawImage = new RawImage(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height, info.channels);
  const inputs = await processor(rawImage);
  const output = await visionModel(inputs);
  const embeds = output.image_embeds;
  const rawVec = embeds.data;
  dim = rawVec.length;

  const norm = l2Normalize(rawVec);
  const quantized = quantizeInt8(norm);

  for (const pin of group) {
    vectors[pin.id] = quantized;
  }

  done++;
  if (done % 50 === 0 || done === uniqueBases.length) {
    const elapsed = (Date.now() - started) / 1000;
    const rate = done / Math.max(0.1, elapsed);
    const eta = Math.round((uniqueBases.length - done) / Math.max(0.1, rate));
    console.log(`  ${done}/${uniqueBases.length} (${rate.toFixed(1)} img/s, ~${eta}s left)`);
  }
}

const payload = {
  model: MODEL_ID,
  dtype: DTYPE,
  dim,
  encoding: 'int8-base64',
  generatedAt: Date.now(),
  vectors
};

await writeFile(OUT_PATH, JSON.stringify(payload));
const totalSec = ((Date.now() - started) / 1000).toFixed(1);
console.log(`Wrote ${Object.keys(vectors).length} ${dim}-d CLIP embeddings to ${path.relative(ROOT, OUT_PATH)} in ${totalSec}s.`);
