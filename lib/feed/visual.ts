import sharp from 'sharp';

function l2normalize(arr: number[]): number[] {
  const norm = Math.sqrt(arr.reduce((sum, v) => sum + v * v, 0)) || 1;
  return arr.map((v) => v / norm);
}

function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function paletteTags([r, g, b]: [number, number, number]): [string, string] {
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const light = lum < 0.2 ? 'low-light' : lum < 0.42 ? 'muted' : lum < 0.68 ? 'natural-light' : 'high-key';
  const temp = r - b > 20 ? 'warm tones' : r - b < -18 ? 'cool tones' : 'neutral tones';
  return [light, temp];
}

export interface ProcessedUploadImage {
  width: number;
  height: number;
  aspect: number;
  dominant: string;
  lqip: string;
  dhash: string;
  embedding: number[];
  palette: [string, string];
  webp480: Buffer;
  webp960: Buffer;
}

export async function processUploadImage(input: Buffer): Promise<ProcessedUploadImage> {
  // Auto-orient EXIF rotation, strip alpha, normalize to sRGB.
  const oriented = sharp(input).rotate().removeAlpha().toColorspace('srgb');
  const meta = await oriented.metadata();
  if (!meta.width || !meta.height) {
    throw new Error('Could not read image dimensions.');
  }
  if (Math.min(meta.width, meta.height) < 240) {
    throw new Error('Image is too small (minimum 240px on each side).');
  }

  const width = 960;
  const height = Math.max(240, Math.round((meta.height / meta.width) * width));
  const aspect = width / height;

  const [webp480, webp960, raw48, hashBuffer, avgObj, lqipBuffer] = await Promise.all([
    oriented.clone().resize({ width: 480, withoutEnlargement: true }).webp({ quality: 74 }).toBuffer(),
    oriented.clone().resize({ width: 960, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer(),
    oriented.clone().resize(48, 48, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true }),
    oriented.clone().resize(9, 8, { fit: 'fill' }).grayscale().raw().toBuffer(),
    oriented.clone().resize(1, 1, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true }),
    oriented.clone().resize(24).webp({ quality: 32 }).toBuffer()
  ]);

  const { data, info } = raw48;
  const channels = info.channels;
  const labCells = Array.from({ length: 16 }, () => [0, 0, 0]);
  const edgeCells = Array.from({ length: 16 }, () => 0);
  const hueHist = Array.from({ length: 16 }, () => 0);
  const lumHist = Array.from({ length: 16 }, () => 0);
  const gray = new Float64Array(48 * 48);
  let pixels = 0;

  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const o = (y * 48 + x) * channels;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const lab = rgbToLab(r, g, b);
      const cell = Math.min(3, Math.floor(y / 12)) * 4 + Math.min(3, Math.floor(x / 12));
      labCells[cell][0] += lab[0];
      labCells[cell][1] += lab[1];
      labCells[cell][2] += lab[2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const v = mx / 255;
      const s = mx === 0 ? 0 : (mx - mn) / mx;
      if (mx !== mn) {
        let h: number;
        if (mx === r) h = ((g - b) / (mx - mn)) % 6;
        else if (mx === g) h = (b - r) / (mx - mn) + 2;
        else h = (r - g) / (mx - mn) + 4;
        h = (h * 60 + 360) % 360;
        hueHist[Math.min(15, Math.floor((h / 360) * 16))] += s * v;
      }
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      lumHist[Math.min(15, Math.floor(lum * 16))] += 1;
      gray[y * 48 + x] = lum;
      pixels++;
    }
  }

  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const gx = x < 47 ? Math.abs(gray[y * 48 + x + 1] - gray[y * 48 + x]) : 0;
      const gy = y < 47 ? Math.abs(gray[(y + 1) * 48 + x] - gray[y * 48 + x]) : 0;
      const cell = Math.min(3, Math.floor(y / 12)) * 4 + Math.min(3, Math.floor(x / 12));
      edgeCells[cell] += gx + gy;
    }
  }

  const labBlock: number[] = [];
  for (const [L, A, B] of labCells) {
    labBlock.push(L / 144 / pixels, (A + 128) / 255 / pixels, (B + 128) / 255 / pixels);
  }
  const hueBlock = hueHist.map((val) => val / pixels);
  const lumBlock = lumHist.map((val) => val / pixels);
  const edgeMax = Math.max(...edgeCells, 1e-6);
  const edgeBlock = edgeCells.map((val) => val / edgeMax);

  const embedding = l2normalize([
    ...l2normalize(labBlock),
    ...l2normalize(hueBlock),
    ...l2normalize(lumBlock),
    ...l2normalize(edgeBlock)
  ]).map((val) => Math.round(val * 1e5) / 1e5);

  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      bits += hashBuffer[y * 9 + x] > hashBuffer[y * 9 + x + 1] ? '1' : '0';
    }
  }
  const dhash = BigInt('0b' + bits).toString(16).padStart(16, '0');

  const avg: [number, number, number] = [avgObj.data[0], avgObj.data[1], avgObj.data[2]];
  const dominant = '#' + avg.map((val) => val.toString(16).padStart(2, '0')).join('');
  const lqip = 'data:image/webp;base64,' + lqipBuffer.toString('base64');

  return {
    width,
    height,
    aspect,
    dominant,
    lqip,
    dhash,
    embedding,
    palette: paletteTags(avg),
    webp480,
    webp960
  };
}
