// Builds labeled contact sheets from downloaded images so the seed corpus can
// be visually audited and topic-tagged before dataset generation.
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const TMP = path.join(ROOT, 'scripts', '.tmp');
const RAW = path.join(ROOT, 'public', 'pins', 'raw');
const report = JSON.parse(await readFile(path.join(TMP, 'download-report.json'), 'utf8'));

const TILE = 240;
const GAP = 10;
const COLS = 6;
const PER_SHEET = 48;
const PAD = 28;

await mkdir(TMP, { recursive: true });

for (let s = 0; s < Math.ceil(report.length / PER_SHEET); s++) {
  const chunk = report.slice(s * PER_SHEET, (s + 1) * PER_SHEET);
  const rowCount = Math.ceil(chunk.length / COLS);
  const width = COLS * TILE + (COLS + 1) * GAP;
  const height = rowCount * (TILE + 34) + (rowCount + 1) * GAP + PAD * 2;

  const composites = [];
  for (let i = 0; i < chunk.length; i++) {
    const entry = chunk[i];
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const x = GAP + col * (TILE + GAP);
    const y = PAD + GAP + row * (TILE + 34 + GAP);
    const tile = await sharp(path.join(RAW, `${entry.id}.jpg`))
      .resize(TILE, TILE, { fit: 'cover' })
      .toBuffer();
    composites.push({ input: tile, left: x, top: y });
    const label = `#${s * PER_SHEET + i + 1} ${entry.group.slice(0, 5)} ${entry.width}x${entry.height}`;
    const svg = Buffer.from(
      `<svg width="${TILE}" height="26"><rect width="100%" height="100%" fill="#ffffff"/><text x="6" y="18" font-family="Arial" font-size="14" fill="#111">${label}</text></svg>`
    );
    composites.push({ input: svg, left: x, top: y + TILE + 2 });
  }

  const sheet = await sharp({
    create: { width, height, channels: 3, background: '#e9e5dc' }
  })
    .composite(composites)
    .jpeg({ quality: 82 })
    .toFile(path.join(TMP, `sheet-${s + 1}.jpg`));
  console.log(`sheet-${s + 1}.jpg`, sheet.width, sheet.height);
}
