// Tops up thin Visualize topics with photography from the Unsplash API.
// Downloads originals locally into public/pins/raw/more/, applies the same
// relevance, dimension, and dHash dedupe gates as fetch-more-images.mjs,
// appends to scripts/corpus/more.json with per-entry license metadata, and
// regenerates scripts/corpus/CREDITS.md.
//
// Usage:
//   node scripts/fetch-unsplash.mjs                  # makeup & jewelry -> 30
//   node scripts/fetch-unsplash.mjs --topic=makeup   # single topic
//   node scripts/fetch-unsplash.mjs --target=35      # override target count
//   node scripts/fetch-unsplash.mjs --dry            # search/filter only
//   node scripts/fetch-unsplash.mjs --key=<ACCESS_KEY>
//
// Auth: reads UNSPLASH_ACCESS_KEY from --key=, process.env, or .env.local.
import { access, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'pins', 'raw', 'more');
const CORPUS = path.join(ROOT, 'scripts', 'corpus');
const MANIFEST = path.join(CORPUS, 'more.json');
const CREDITS = path.join(CORPUS, 'CREDITS.md');

const PLAN = {
  makeup: {
    target: 50,
    queries: [
      'nail art manicure aesthetic',
      'hairstyle braids hair editorial',
      'makeup cosmetics flat lay',
      'lipstick beauty editorial'
    ]
  },
  jewelry: {
    target: 30,
    queries: [
      'gold jewelry minimal aesthetic',
      'necklace pendant close up',
      'earrings jewelry editorial'
    ]
  },
  autos: {
    target: 30,
    queries: [
      'classic car vintage automotive',
      'sports car detail chrome',
      'vintage motorcycle cafe racer'
    ]
  },
  sports: {
    target: 60,
    queries: [
      'basketball court hoop aesthetic',
      'surfing ocean wave surfer',
      'tennis court racket player',
      'football soccer pitch stadium'
    ]
  },
  wallpapers: {
    target: 30,
    queries: [
      'minimal aesthetic wallpaper sky clouds',
      'abstract gradient texture wallpaper',
      'dark aesthetic moody minimal background'
    ]
  },
  tattoos: {
    target: 28,
    queries: [
      'minimalist fine line tattoo arm',
      'floral tattoo ink art skin',
      'tattoo artist hand tattoo aesthetic'
    ]
  },
  weddings: {
    target: 30,
    queries: [
      'bride wedding dress aesthetic editorial',
      'wedding bouquet floral ceremony',
      'wedding table decor candles reception'
    ]
  },
  crafts: {
    target: 28,
    queries: [
      'crochet knitting yarn handmade aesthetic',
      'embroidery sewing craft studio table',
      'diy handmade paper craft woodworking'
    ]
  },
  fashion: {
    target: 36,
    queries: [
      'streetwear outfit aesthetic fashion',
      'minimalist outfit style lookbook',
      'vintage fashion coat dress editorial'
    ]
  },
  interiors: {
    target: 30,
    queries: [
      'cozy aesthetic bedroom decor minimal',
      'modern living room home decor interior',
      'aesthetic kitchen dining room design'
    ]
  },
  food: {
    target: 34,
    queries: [
      'artisan pastry cake dessert baking',
      'homemade pasta dinner recipe aesthetic',
      'aesthetic brunch breakfast food photography'
    ]
  },
  art: {
    target: 34,
    queries: [
      'sketchbook pencil drawing art aesthetic',
      'watercolor painting studio canvas',
      'oil painting palette art studio'
    ]
  },
  travel: {
    target: 45,
    queries: [
      'amalfi coast italy aesthetic travel',
      'kyoto japan street travel aesthetic',
      'santorini paris aesthetic destination'
    ]
  }
};

const RULES = {
  makeup: {
    allow: /make ?-?up|cosmetic|lipstick|mascara|eyelin|eyeshadow|eye shadow|lip gloss|lipgloss|concealer|blush\b|bronzer|highlighter|makeup brush|brushes|palettes?\b|nail|nails|manicure|pedicure|hair|hairstyle|braid|salon|glitter|pigment|eyebrow|eyelash|lashes|perfume|fragrance|cosmetology|beauty|skincare|skin care|lip\b|lips\b|vanity|serum|cream|foundation/i,
    deny: /cake|cupcake|cookie|breakfast|coffee|kitchen|restaurant|wall\b|building|street|landscape|mountain|snow|ski\b|car\b|dog\b|cat\b/i
  },
  jewelry: {
    allow: /jewel|jewelry|jewellery|jeweled|jewelled|necklace|earring|bracelet|bangle|pendant|brooch|gemstone|diamond|anklet|tiara|cufflink|signet|cameo|pearl|ring\b|rings\b|gold\b|silver\b|chain\b|locket|watch\b|wristwatch/i,
    deny: /goldfish|boxing|ring road|\bmine\b|wreath|drain|sink|phone|clock tower|chefchaouen|compass|\bcoast\b|canyon|mount|hill|river|lake|deer|gull|bird|\bdog\b|\bcat\b|kitten|puppy|running|trek|street scene|traffic|wedding couple|bride and groom/i
  },
  autos: {
    allow: /\bcar\b|\bcars\b|auto|automotive|motorcycle|motorbike|vehicle|roadster|coupe|sedan|porsche|ferrari|bmw|mercedes|volkswagen|mustang|steering|dashboard|headlight|wheel|classic|vintage/i,
    deny: /toy\b|lego|train|airplane|plane|boat|ship|bicycle|bike lane|traffic jam|parking lot|crash|accident/i
  },
  sports: {
    allow: /basket ?ball|soccer|football|tennis|surf|surfer|surfing|cycl|bicycle|bike|running|runner|track\b|sprint|marathon|skate ?board|skater|climb|climber|boxing|boxer|swim|swimmer|volleyball|baseball|golf|hockey|ski|snowboard|gym|workout|athlete|athletic|stadium|court\b|pitch\b|hoop\b|racket|ball\b|kayak|paddle|yoga|training|sport/i,
    deny: /basket weav|wicker|\bchair\b|\begg\b|dog\b|cat\b|puppy|kitten|wildlife|bird|deer|wedding|coffee|cake|food|makeup|lipstick/i
  },
  wallpapers: {
    allow: /sky|cloud|gradient|abstract|minimal|pastel|moon|horizon|texture|wave|sunset|sunrise|mountain|ocean|forest|light|shadow|mist|fog|water|star|aurora|pattern|blue|pink|purple|dark|silhouette|reflection/i,
    deny: /portrait|selfie|crowd|traffic|office|laptop|food|meal|burger|pizza|dog\b|cat\b|wedding/i
  },
  tattoos: {
    allow: /tattoo|tattoos|tattooed|ink|inked|sleeve|arm\b|back\b|hand\b|shoulder|wrist|ankle|neck|skin/i,
    deny: /cat\b|dog\b|food|cake|car\b|building|mountain|landscape|beach/i
  },
  weddings: {
    allow: /wedding|bride|bridal|groom|bouquet|veil|gown|dress|ceremony|aisle|reception|floral|flowers|ring|rings|table|candle|champagne|couple/i,
    deny: /funeral|grave|car\b|traffic|gym|sport|cat\b|dog\b|laptop|office/i
  },
  crafts: {
    allow: /crochet|knit|knitting|yarn|wool|embroidery|stitch|sew|sewing|fabric|thread|needle|craft|diy|handmade|loom|weav|macrame|wood|carv|origami|paper|scissor|quilt|paint|brush|clay|bead|leather|studio/i,
    deny: /car\b|traffic|skyscraper|stadium|wedding|sport|cat\b|dog\b/i
  },
  fashion: {
    allow: /fashion|outfit|style|streetwear|coat|jacket|dress|denim|jeans|sweater|blazer|trench|skirt|suit|boots|sneakers|hat|sunglasses|wardrobe|wearing|model|look/i,
    deny: /cat\b|dog\b|food|cake|car\b|building exterior|landscape/i
  },
  interiors: {
    allow: /room|bedroom|living|kitchen|dining|interior|sofa|couch|bed\b|chair|lamp|shelf|rug|curtain|table|window|apartment|home|decor|wood|minimal|cozy|loft/i,
    deny: /car\b|traffic|stadium|mountain|beach|dog\b|cat\b/i
  },
  food: {
    allow: /food|cake|pastry|croissant|bread|pasta|pizza|dessert|cookie|tart|pie|salad|breakfast|brunch|dinner|lunch|meal|plate|bowl|fruit|berry|chocolate|pancake|waffle|sushi|ramen|soup|dish|baking|baked|cupcake|donut|muffin/i,
    deny: /car\b|traffic|building|portrait|wedding|dog\b|cat\b/i
  },
  art: {
    allow: /art|paint|painting|drawing|sketch|sketchbook|watercolor|acrylic|oil|canvas|brush|palette|pencil|charcoal|pastel|ink|sculpture|mural|gallery|studio|artist|easel|abstract/i,
    deny: /car\b|traffic|food|cake|wedding|dog\b|cat\b/i
  },
  travel: {
    allow: /italy|amalfi|japan|kyoto|tokyo|paris|france|greece|santorini|spain|portugal|lisbon|london|switzerland|alps|morocco|bali|coast|village|alley|canal|bridge|street|harbor|harbour|castle|architecture|town|city|travel|train|view/i,
    deny: /laptop|office|gym|makeup|lipstick/i
  }
};

const BLOCKED_TITLE =
  /\b(sign|signage|logo|poster|billboard|magazine|newspaper|screenshot|screen shot|map|diagram|chart|cartoon|clip ?art|clipart|vector|sticker|postcard|stamp|coin|banknote|document|manuscript|font|typography|icon|emblem|flag|banner|album cover|movie poster|film poster|nude|naked|topless|lingerie|underwear|selfie|meme|text message)\b/i;

const TOPIC_HINTS = {
  makeup: /make ?-?up|cosmetic|lipstick|mascara|eye|lip|nail|manicure|hair|braid|brush|palette|glow|pigment|beauty|perfume|skincare/i,
  jewelry: /jewel|necklace|earring|bracelet|gemstone|pearl|gold|silver|pendant|ring|watch/i,
  autos: /\bcar\b|auto|motorcycle|roadster|coupe|porsche|classic|chrome|headlight|dashboard|wheel/i,
  sports: /basketball|soccer|football|tennis|surf|cycl|run|track|skate|climb|box|swim|athlete|court|stadium|sport/i,
  wallpapers: /sky|cloud|gradient|abstract|minimal|pastel|moon|horizon|sunset|mist|aurora|dark/i,
  tattoos: /tattoo|ink|fine line|floral|sleeve|blackwork/i,
  weddings: /wedding|bride|bridal|bouquet|veil|gown|ceremony|reception|floral/i,
  crafts: /crochet|knit|yarn|embroidery|sewing|craft|handmade|loom|weaving|macrame|paper|wood/i,
  fashion: /fashion|outfit|streetwear|coat|jacket|dress|blazer|denim|style|look/i,
  interiors: /bedroom|living room|kitchen|interior|sofa|lamp|decor|cozy|minimal|home/i,
  food: /cake|pastry|croissant|pasta|dessert|baking|brunch|breakfast|bread|chocolate|food/i,
  art: /sketch|drawing|watercolor|painting|canvas|palette|pencil|studio|art/i,
  travel: /italy|amalfi|japan|kyoto|paris|greece|santorini|coast|village|travel|canal/i
};

const MIN_SHORT_SIDE = 560;
const MIN_ASPECT = 0.6;
const MAX_ASPECT = 1.85;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadAccessKey() {
  const argKey = process.argv.find((arg) => arg.startsWith('--key='))?.slice('--key='.length).trim();
  if (argKey) return argKey;
  if (process.env.UNSPLASH_ACCESS_KEY?.trim()) return process.env.UNSPLASH_ACCESS_KEY.trim();

  try {
    const raw = await readFile(path.join(ROOT, '.env.local'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      if (k !== 'UNSPLASH_ACCESS_KEY') continue;
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (v) return v.trim();
    }
  } catch {
    // .env.local not present
  }
  return '';
}

function cleanTitle(raw) {
  const cleaned = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, '')
    .trim();
  if (!cleaned) return '';
  const capped = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  if (capped.length <= 78) return capped;
  const cut = capped.slice(0, 78);
  const space = cut.lastIndexOf(' ');
  return (space > 40 ? cut.slice(0, space) : cut).replace(/[,;:\-\s]+$/, '').trim();
}

function titleAllowed(topic, title) {
  const rule = RULES[topic];
  if (!rule) return true;
  if (rule.deny?.test(title)) return false;
  if (rule.allow && !rule.allow.test(title)) return false;
  return true;
}

function buildImageUrl(rawUrl) {
  const url = new URL(rawUrl);
  url.searchParams.set('w', '1080');
  url.searchParams.set('fit', 'max');
  url.searchParams.set('q', '80');
  url.searchParams.set('fm', 'jpg');
  return url.toString();
}

function formatCreator(user) {
  const name = String(user?.name ?? '').trim();
  const username = String(user?.username ?? '').trim();
  if (name && username && name.toLowerCase() !== username.toLowerCase()) {
    return `${name} ${username}`;
  }
  return name || username || 'Unknown';
}

async function unsplashSearch(accessKey, query, page = 1) {
  const params = new URLSearchParams({
    query,
    per_page: '30',
    page: String(page),
    orientation: 'portrait'
  });
  const url = `https://api.unsplash.com/search/photos?${params}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Client-ID ${accessKey}`,
        'Accept-Version': 'v1',
        'user-agent': 'VisualizeSeed/0.1 (prototype corpus builder)'
      },
      signal: AbortSignal.timeout(30000)
    });
    if (res.ok) {
      const remaining = res.headers.get('x-ratelimit-remaining');
      const data = await res.json();
      return { results: data.results ?? [], remaining };
    }
    if (res.status === 401) {
      throw new Error('Unsplash API returned 401 Unauthorized — check UNSPLASH_ACCESS_KEY');
    }
    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers.get('x-ratelimit-remaining');
      throw new Error(`Unsplash API rate limited (${res.status}, remaining=${remaining ?? '?'})`);
    }
    if (res.status >= 500) {
      await sleep(3000 * (attempt + 1));
      continue;
    }
    throw new Error(`Unsplash API ${res.status}`);
  }
  return { results: [], remaining: null };
}

function accept(photo, topic, seenTitles, seenUrls) {
  if (!photo?.id || !photo?.urls?.raw) return null;
  const landingUrl = String(photo.links?.html ?? `https://unsplash.com/photos/${photo.id}`).trim();
  if (seenUrls.has(landingUrl)) return null;

  const width = Number(photo.width ?? 0);
  const height = Number(photo.height ?? 0);
  if (width < 900 || Math.min(width, height) < MIN_SHORT_SIDE) return null;
  const aspect = width / height;
  if (aspect < MIN_ASPECT || aspect > MAX_ASPECT) return null;

  const rawTitle = photo.alt_description || photo.description || '';
  const title = cleanTitle(rawTitle);
  if (title.length < 8) return null;
  if (BLOCKED_TITLE.test(title)) return null;
  if (!titleAllowed(topic, title)) return null;

  const key = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (seenTitles.has(key)) return null;
  seenTitles.add(key);
  seenUrls.add(landingUrl);

  return {
    id: photo.id,
    topic,
    title,
    creator: formatCreator(photo.user),
    license: 'Unsplash License',
    source: 'Unsplash',
    landingUrl,
    downloadUrl: buildImageUrl(photo.urls.raw),
    width,
    height
  };
}

function score(candidate, query) {
  const hint = TOPIC_HINTS[candidate.topic];
  let value = 0;
  if (hint?.test(candidate.title)) value += 3;
  const terms = query.split(/\s+/).filter((t) => t.length > 2);
  if (terms.length && new RegExp(terms.join('|'), 'i').test(candidate.title)) value += 2;
  const aspect = candidate.width / candidate.height;
  if (aspect > 0.64 && aspect < 1.35) value += 1;
  if (candidate.title.length >= 12 && candidate.title.length <= 56) value += 1;
  return value;
}

const hashName = (text) => {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

async function download(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      headers: { 'user-agent': 'VisualizeSeed/0.1 (prototype corpus builder)' },
      signal: AbortSignal.timeout(60000)
    });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (res.status !== 429 && res.status < 500) throw new Error(`http ${res.status}`);
    await sleep(2500 * (attempt + 1));
  }
  throw new Error('download rate limited');
}

async function dhashBuffer(input) {
  const buffer = await sharp(input).resize(9, 8, { fit: 'fill' }).grayscale().raw().toBuffer();
  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      bits += buffer[y * 9 + x] > buffer[y * 9 + x + 1] ? '1' : '0';
    }
  }
  return bits;
}

function hamming(a, b) {
  let distance = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i]) distance++;
  return distance;
}

function buildCredits(entries) {
  const topicOrder = [];
  const byTopic = new Map();
  for (const entry of entries) {
    if (!byTopic.has(entry.topic)) {
      topicOrder.push(entry.topic);
      byTopic.set(entry.topic, []);
    }
    byTopic.get(entry.topic).push(entry);
  }

  const lines = [
    '# Image credits',
    '',
    'Corpus images are sourced from Wikimedia Commons (CC0 / public domain) and Unsplash (Unsplash License). Per-entry license and source are listed below.',
    ''
  ];
  for (const topic of topicOrder) {
    const list = byTopic.get(topic);
    if (!list?.length) continue;
    lines.push(`## ${topic} (${list.length})`, '');
    for (const entry of list) {
      const sourceLabel = entry.source ? `, ${entry.source}` : '';
      lines.push(`- ${entry.title} — ${entry.creator} (${entry.license}${sourceLabel}) — ${entry.landingUrl}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

const only = process.argv.find((arg) => arg.startsWith('--topic='))?.split('=')[1];
const targetOverrideRaw = process.argv.find((arg) => arg.startsWith('--target='))?.split('=')[1];
const targetOverride = targetOverrideRaw ? Number(targetOverrideRaw) : null;
const dry = process.argv.includes('--dry');

if (only && !PLAN[only]) {
  console.error(`Unknown topic "${only}". Supported Unsplash topics: ${Object.keys(PLAN).join(', ')}`);
  process.exit(1);
}

const accessKey = await loadAccessKey();
if (!accessKey) {
  console.error(
    'Missing UNSPLASH_ACCESS_KEY.\n' +
      'Add UNSPLASH_ACCESS_KEY=<your_access_key> to .env.local (gitignored) or pass --key=<your_access_key>.'
  );
  process.exit(1);
}

await mkdir(OUT, { recursive: true });
await mkdir(CORPUS, { recursive: true });

let existing = [];
try {
  existing = JSON.parse(await readFile(MANIFEST, 'utf8'));
} catch {
  existing = [];
}

const existingByTopic = new Map();
for (const entry of existing) {
  const list = existingByTopic.get(entry.topic) ?? [];
  list.push(entry);
  existingByTopic.set(entry.topic, list);
}

const seenTitles = new Set(
  existing.map((entry) => entry.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
);
const seenUrls = new Set(existing.map((entry) => entry.landingUrl));

// Preload dHashes from data/pins.json (covers all existing pins even without raw/)
// plus any existing raw files on disk so we avoid near-dupes.
const knownHashes = [];
const knownHashSet = new Set();
try {
  const pinsData = JSON.parse(await readFile(path.join(ROOT, 'data', 'pins.json'), 'utf8'));
  for (const pin of pinsData.pins ?? []) {
    const hex = pin?.image?.dhash;
    if (typeof hex === 'string' && /^[0-9a-f]{16}$/i.test(hex)) {
      const bits = BigInt('0x' + hex).toString(2).padStart(64, '0');
      if (!knownHashSet.has(bits)) {
        knownHashSet.add(bits);
        knownHashes.push(bits);
      }
    }
  }
} catch {
  // data/pins.json not present yet
}
for (const entry of existing) {
  const filePath = path.join(OUT, entry.file);
  try {
    await access(filePath);
    const bits = await dhashBuffer(filePath);
    if (!knownHashSet.has(bits)) {
      knownHashSet.add(bits);
      knownHashes.push(bits);
    }
  } catch {
    // raw file not present locally; already covered by data/pins.json
  }
}

const pickedByTopic = new Map();
let lastRemaining = null;

for (const [topic, config] of Object.entries(PLAN)) {
  if (only && topic !== only) continue;
  const target = Number.isFinite(targetOverride) && targetOverride > 0 ? targetOverride : config.target;
  const currentCount = (existingByTopic.get(topic) ?? []).length;
  const needed = Math.max(0, target - currentCount);
  if (!needed) {
    console.log(`${topic}: complete (${currentCount}/${target})`);
    continue;
  }

  const buckets = [];
  let found = 0;
  for (const query of config.queries) {
    if (found >= needed * 2) break;
    const { results, remaining } = await unsplashSearch(accessKey, query, 1);
    lastRemaining = remaining ?? lastRemaining;
    const bucket = [];
    for (const photo of results) {
      const candidate = accept(photo, topic, seenTitles, seenUrls);
      if (candidate) bucket.push(candidate);
    }
    bucket.sort((a, b) => score(b, query) - score(a, query));
    buckets.push(bucket);
    found += bucket.length;
    await sleep(600);
  }

  // Round-robin across query buckets for variety; keep a small buffer for download/dHash drops.
  const bufferLimit = Math.ceil(needed * 1.4) + 4;
  const chosen = [];
  let round = 0;
  while (chosen.length < bufferLimit && buckets.some((b) => b.length > round)) {
    for (const bucket of buckets) {
      const candidate = bucket[round];
      if (candidate && chosen.length < bufferLimit) chosen.push(candidate);
    }
    round++;
  }
  pickedByTopic.set(topic, { needed, target, currentCount, candidates: chosen });
  console.log(
    `${topic}: ${chosen.length} candidates for +${needed} needed (have ${currentCount}/${target})` +
      (lastRemaining !== null ? ` [api remaining: ${lastRemaining}]` : '')
  );
}

if (dry) {
  for (const [topic, info] of pickedByTopic) {
    console.log(`\n-- ${topic} (sample titles) --`);
    for (const c of info.candidates.slice(0, info.needed)) {
      console.log(`  - ${c.title} — ${c.creator} (${c.width}x${c.height})`);
    }
  }
  process.exit(0);
}

const added = [];
let failures = 0;

for (const [topic, info] of pickedByTopic) {
  let keptForTopic = 0;
  for (const candidate of info.candidates) {
    if (keptForTopic >= info.needed) break;
    const file = `${topic}-${hashName(candidate.landingUrl)}.jpg`;
    const filePath = path.join(OUT, file);
    try {
      const buffer = await download(candidate.downloadUrl);
      const meta = await sharp(buffer).metadata();
      if (!meta.width || !meta.height) throw new Error('missing dimensions');
      if (meta.width < 800 || Math.min(meta.width, meta.height) < MIN_SHORT_SIDE) {
        throw new Error(`small ${meta.width}x${meta.height}`);
      }
      const bits = await dhashBuffer(buffer);
      if (knownHashes.some((h) => hamming(h, bits) <= 6)) {
        process.stdout.write('d');
        continue;
      }
      await writeFile(filePath, buffer);
      knownHashes.push(bits);
      added.push({
        file,
        topic: candidate.topic,
        title: candidate.title,
        creator: candidate.creator,
        license: candidate.license,
        source: candidate.source,
        landingUrl: candidate.landingUrl,
        width: meta.width,
        height: meta.height
      });
      keptForTopic++;
      process.stdout.write('.');
      await sleep(120);
    } catch (error) {
      failures++;
      if (failures <= 8) process.stdout.write(`\n[fail] ${candidate.id}: ${error}\n`);
      process.stdout.write('x');
    }
  }
  console.log(`\n${topic}: +${keptForTopic} saved (total ${info.currentCount + keptForTopic}/${info.target})`);
}

if (!added.length) {
  console.log('No new images added; manifest unchanged.');
  process.exit(0);
}

const merged = [...existing, ...added];
await writeFile(MANIFEST, JSON.stringify(merged, null, 2));
await writeFile(CREDITS, buildCredits(merged));

const byTopic = {};
for (const entry of merged) {
  byTopic[entry.topic] = (byTopic[entry.topic] ?? 0) + 1;
}
console.log(`\nAdded ${added.length} Unsplash images (${merged.length} total in more.json).`);
console.log({ makeup: byTopic.makeup, jewelry: byTopic.jewelry });
