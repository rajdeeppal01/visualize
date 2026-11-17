import type { PinInsight, StoredImage } from './types';

const HUE_WORDS = [
  'ember',
  'orange',
  'amber',
  'gold',
  'lime',
  'green',
  'forest',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'magenta',
  'rose'
];

const WARM_BINS = new Set([0, 1, 2, 3, 14, 15]);
const COOL_BINS = new Set([5, 6, 7, 8, 9, 10, 11]);

function hueWord(index: number): string {
  return HUE_WORDS[index] ?? 'neutral';
}

function rgbOf(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255
  ];
}

function dominantName(hex: string): string {
  const [r, g, b] = rgbOf(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (l < 0.1) return 'near-black';
  if (s < 0.08) {
    if (l > 0.85) return 'off-white';
    if (l > 0.6) return 'stone grey';
    if (l > 0.35) return 'slate grey';
    return 'charcoal';
  }
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const word =
    h < 15 ? 'red'
    : h < 40 ? 'orange'
    : h < 65 ? 'amber'
    : h < 90 ? 'gold'
    : h < 150 ? 'green'
    : h < 175 ? 'teal'
    : h < 200 ? 'cyan'
    : h < 240 ? 'blue'
    : h < 270 ? 'indigo'
    : h < 300 ? 'violet'
    : h < 330 ? 'magenta'
    : h < 355 ? 'rose'
    : 'red';
  const adjective =
    l > 0.8 ? 'pale' : l > 0.62 ? 'soft' : l < 0.2 ? 'deep' : l < 0.34 ? 'dark' : s > 0.62 ? 'vivid' : s < 0.3 ? 'dusty' : 'warm';
  return `${adjective} ${word}`;
}

function normalize(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + value, 0) || 1;
  return values.map((value) => value / total);
}

export function buildInsight(image: StoredImage): PinInsight {
  const embedding = image.embedding;
  const hue = normalize(embedding.slice(48, 64));
  const lum = normalize(embedding.slice(64, 80));
  const edge = embedding.slice(80, 96);

  const hueOrder = hue.map((value, index) => ({ value, index })).sort((a, b) => b.value - a.value);
  const peak = hueOrder[0];
  const second = hueOrder.find((entry) => Math.abs(entry.index - peak.index) > 1 && entry.value > 0.085) ?? null;

  const warmMass = hue.reduce((sum, value, index) => (WARM_BINS.has(index) ? sum + value : sum), 0);
  const coolMass = hue.reduce((sum, value, index) => (COOL_BINS.has(index) ? sum + value : sum), 0);
  const warmth = warmMass > coolMass * 1.25 ? 'warm' : coolMass > warmMass * 1.25 ? 'cool' : 'neutral';

  const mean = lum.reduce((sum, value, index) => sum + value * ((index + 0.5) / 16), 0);
  const variance = lum.reduce((sum, value, index) => sum + value * ((index + 0.5) / 16 - mean) ** 2, 0);
  const deviation = Math.sqrt(variance);
  const light =
    mean < 0.24 ? 'low-key' : mean < 0.4 ? 'moody' : mean < 0.56 ? 'balanced' : mean < 0.72 ? 'airy' : 'high-key';
  const contrast = deviation < 0.15 ? 'flat' : deviation < 0.25 ? 'balanced' : 'punchy';

  const edgeTotal = edge.reduce((sum, value) => sum + value, 0) || 1;
  const rows = [0, 1, 2, 3].map((row) => edge.slice(row * 4, row * 4 + 4).reduce((sum, value) => sum + value, 0));
  const focusRow = rows.indexOf(Math.max(...rows));
  const focus = (['top', 'upper', 'lower', 'bottom'] as const)[focusRow] ?? 'middle';
  const center = edge[5] + edge[6] + edge[9] + edge[10];
  const detail = center / edgeTotal > 0.4 ? 'centered' : 'spread';

  let harmony: PinInsight['harmony'] = 'single';
  if (second) {
    const diff = Math.abs(peak.index - second.index) * 22.5;
    const gap = diff > 180 ? 360 - diff : diff;
    harmony = gap < 35 ? 'analogous' : gap < 80 ? 'near' : gap < 135 ? 'split' : 'opposite';
  }

  return {
    dominantName: dominantName(image.dominant),
    colorA: hueWord(peak.index),
    colorB: second ? hueWord(second.index) : null,
    warmth,
    light,
    contrast,
    detail,
    focus,
    harmony
  };
}
