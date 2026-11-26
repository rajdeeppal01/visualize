// Grows the Visualize corpus with CC0 photography from Wikimedia Commons.
// Every file must come from the "Images from Unsplash" category, carry a CC0
// or public-domain license, and pass sharp validation before it is written.
// The manifest this produces is the seed pipeline's input of record.
import { access, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'pins', 'raw', 'more');
const CORPUS = path.join(ROOT, 'scripts', 'corpus');
const MANIFEST = path.join(CORPUS, 'more.json');
const CREDITS = path.join(CORPUS, 'CREDITS.md');

const PLAN = {
  interiors: { target: 10, queries: ['interior', 'living room', 'bedroom', 'apartment'] },
  architecture: { target: 20, queries: ['architecture', 'building facade', 'skyscraper'] },
  ceramics: { target: 30, queries: ['pottery', 'vase', 'ceramic', 'clay', 'bowl', 'mug', 'stoneware'] },
  objects: { target: 32, queries: ['still life', 'vase', 'chair', 'lamp', 'sculpture', 'bottle', 'objects', 'shelf', 'table', 'minimal'] },
  botanicals: { target: 24, queries: ['plant', 'flowers', 'houseplant', 'fern', 'cactus', 'leaf', 'garden'] },
  art: { target: 16, queries: ['abstract', 'painting', 'sculpture', 'texture', 'paint'] },
  fashion: { target: 16, queries: ['fashion', 'style', 'outfit'] },
  portraits: { target: 32, queries: ['portrait', 'model', 'face', 'people', 'person'] },
  food: { target: 14, queries: ['food', 'breakfast', 'dinner table'] },
  ritual: { target: 22, queries: ['coffee', 'tea', 'candle', 'meditation', 'journal'] },
  travel: { target: 30, queries: ['travel', 'road trip', 'backpacking'] },
  landscapes: { target: 16, queries: ['landscape', 'mountain', 'forest'] },
  water: { target: 30, queries: ['ocean', 'beach', 'waves', 'lake'] },
  desert: { target: 28, queries: ['desert', 'dunes', 'canyon', 'sand'] },
  night: { target: 28, queries: ['night city', 'night sky', 'neon'] },
  street: { target: 30, queries: ['street', 'city', 'alley', 'urban', 'crosswalk', 'market', 'subway'] },
  wildlife: { target: 30, queries: ['wildlife', 'bird', 'animal', 'deer', 'bear', 'owl', 'fox', 'eagle', 'wolf'] },
  workspace: { target: 30, queries: ['workspace', 'desk', 'studio'] },
  autos: { target: 24, queries: ['car', 'classic car', 'motorcycle'] },
  music: { target: 28, queries: ['music', 'concert', 'vinyl record', 'guitar'] },
  sports: { target: 28, queries: ['basketball', 'football sport', 'soccer', 'tennis', 'running track', 'cycling', 'skateboard', 'swimming', 'volleyball', 'gym workout', 'surfing', 'hockey'] },
  makeup: { target: 24, queries: ['makeup', 'cosmetics', 'lipstick', 'eyeshadow', 'makeup brushes', 'nail polish', 'mascara', 'perfume bottle', 'skincare products', 'makeup palette', 'lip gloss', 'eyeliner makeup', 'makeup look', 'beauty product', 'brushes makeup', 'eyebrow pencil', 'manicure nails', 'makeover', 'cosmetic product', 'foundation makeup', 'blush makeup', 'lipstick tube', 'makeup flat lay', 'beauty cosmetics'] },
  pets: { target: 30, queries: ['cat', 'dog', 'kitten', 'puppy', 'cat sitting', 'dog portrait', 'kitten playing', 'dog outdoors'] },
  gardens: { target: 28, queries: ['garden', 'flower bed', 'greenhouse', 'rose garden', 'garden path', 'garden hedge', 'backyard garden', 'courtyard garden'] },
  books: { target: 26, queries: ['book', 'stack of books', 'library', 'bookshelf', 'reading book', 'old books', 'open book', 'book pages'] },
  winter: { target: 28, queries: ['snow', 'snowy forest', 'winter', 'frost', 'snowflakes', 'snow mountain', 'frozen lake', 'winter light'] },
  drinks: { target: 26, queries: ['cocktail', 'espresso', 'latte art', 'wine glass', 'iced drink', 'matcha tea', 'lemonade', 'coffee pour'] },
  jewelry: { target: 24, queries: ['jewelry', 'necklace', 'earrings', 'bracelet', 'gemstone', 'ring jewelry', 'pearls', 'gold jewelry'] }
};

// A title is the only cheap signal we have before the image lands, so each topic
// gets a vocabulary gate plus a denial list for the near-misses the search
// returns (florals under ceramics, food under objects, pets under portraits).
const RULES = {
  interiors: {
    allow: /interior|room|apartment|loft|sofa|chair|bedroom|kitchen|living|home|decor|wall|window|table|furniture/i,
    deny: /norway|coffee shop|restaurant|office|wedding/i
  },
  architecture: {},
  ceramics: {
    allow: /ceramic|pottery|clay|vase|bowl|mug|cup|glaze|stoneware|porcelain|terracotta|jug|pitcher|plate/i,
    deny: /flower|floral|tulip|peony|lily|rose|camera|cafe|ice cream|fruit|smoothie|egg|breakfast|church|lisboa|signs of spring|study of things|focus point|mud games|woman|plant|succulent|ramen|noodle|soup|mushroom|writing|laptop|pottery shed|\bpen\b|berries|okra|chopsticks|tea bag/i
  },
  objects: {
    allow: /object|still life|product|chair|lamp|clock|bottle|design|minimal|flat lay|vase|cup|bowl|book|bag|shoe|hat|watch|sculpture|ceramic/i,
    deny: /pancake|scone|sandwich|bread|breakfast|grapefruit|recipe|kitchen|salami|honey|fruit|food|meal|dish|clementine|cake|statue|liberty|woman|man\b|drinking|chains|building|balcony|flower|lift my lamp/i
  },
  botanicals: {
    allow: /plant|flower|leaf|leaves|garden|green|fern|cactus|stem|tree|blossom|seedling|succulent|herb|potted|botanical/i,
    deny: /wedding|newlyweds|balcony/i
  },
  art: {
    allow: /art|abstract|paint|texture|colour|color|sculpt|canvas|graffiti|mural|pattern|dye|ink|pigment|collage|brush/i,
    deny: /building|architecture|monument|statue|interchange|railway|landscape|fox|zelenc|zabreznica/i
  },
  fashion: {
    allow: /fashion|outfit|style|dress|coat|jacket|denim|jean|wardrobe|shirt|skirt|suit|knit|streetwear|thrift/i,
    deny: /magazine|room|car\b|interior|antique/i
  },
  portraits: {
    allow: /portrait|face|woman|man|girl|boy|people|person|baby|child|headshot|lady|gentleman/i,
    deny: /cat\b|dog\b|puppy|kitten|watch|clock|rose|flower|plant|sandstone|sunset|lake|university|tokyo|chamonix|snow surface|siberian|light painting|neon|first portrait|\bfox\b/i
  },
  food: {
    allow: /food|breakfast|dinner|lunch|meal|plate|dish|bakery|coffee|tea|wine|fruit|bread|cake|dim sum|smoothie|egg|pizza|pasta|salad|sushi|dessert|feast/i,
    deny: /junc?tion|ferris|wheel|danau/i
  },
  ritual: {
    allow: /coffee|tea|candle|meditat|yoga|journal|morning|ritual|cup|brew|notebook|incense|spa|bath|slow/i,
    deny: /elephant|monkey|animal|rice|field|birthday|collector|building|neon/i
  },
  travel: {
    allow: /travel|road|trip|journey|backpack|adventure|airport|destination|luggage|hike|hiking|wander|explore|vacation|tourist/i
  },
  landscapes: {},
  water: {
    allow: /ocean|sea|beach|wave|coast|lake|water|surf|shore|island|bay|harbour|harbor|tide|river|pool/i,
    deny: /splash|nude|topless|truck|rusty/i
  },
  desert: {
    allow: /desert|dune|sand|canyon|arid|sahara|mesa|badland|salt flat|atacama|mojave/i,
    deny: /wedding|portrait|camera|woman|man\b|princess/i
  },
  night: {
    allow: /night|dark|neon|star|moon|midnight|starry|light trail|twilight|dusk|after dark|milky way/i
  },
  street: {
    allow: /street|alley|city|urban|sidewalk|crosswalk|subway|downtown|road|avenue|boulevard|intersection|corner|market/i,
    deny: /cat\b|dog\b|ocean|beach|surf|forest|tree-lined|stonehenge|letchworth|leaves|fallen/i
  },
  wildlife: {
    allow: /wildlife|animal|bird|fox|deer|bear|elephant|lion|wolf|owl|fish|tiger|eagle|duck|goose|swan|squirrel|rabbit|moose|bison|zebra|giraffe|cheetah|leopard|penguin|seal|whale|dolphin|frog|insect|butterfly|snake|lizard|turtle|monkey|ape|wild/i,
    deny: /dog\b|puppy|cat\b|kitten|portrait|person|skull/i
  },
  workspace: {
    allow: /workspace|desk|office|studio|laptop|computer|notebook|atelier|work table|keyboard|screen|designer/i
  },
  autos: {
    allow: /car|auto|motorcycle|vehicle|roadster|steer|dashboard|wheel|engine|garage|classic/i,
    deny: /arm door handle/i
  },
  music: {
    allow: /music|concert|vinyl|record|guitar|piano|stage|band|dj|instrument|speaker|headphone|singer|drum|microphone|audio|melody/i,
    deny: /hall|architecture/i
  },
  sports: {
    allow: /basketball|baseball|softball|football|soccer|futsal|tennis|badminton|volleyball|netball|cricket|rugby|hockey|lacrosse|jogging|marathon|athletic|athlete|cycling|cyclist|skateboard|skateboarding|surfing|surfer|climbing|swimming|swimmer|diving|gym|workout|weightlift|powerlift|crossfit|boxing|martial art|karate|judo|taekwondo|fencing|wrestl|snowboard|parkour|calisthen|paddleboard|kayak|archery|pickleball|padel|goalkeep|penalty|dribbl|sports field|playing (basket|football|tennis|soccer)/i,
    deny: /basket weav|wicker|\bchair\b|stool|\begg\b|eggs|palette|stock photo|billboard|poster|sign\b|turtle|tortoise|bear|fish|whale|dolphin|duck|goose|penguin|frog|otter|\bseal\b|\bdog\b|\bcat\b|animal|wildlife|insect|butterfly|swimming pool/i
  },
  makeup: {
    allow: /make ?-?up|cosmetic|lipstick|mascara|eyelin|eyeshadow|eye shadow|lip gloss|lipgloss|concealer|blush\b|bronzer|highlighter|makeup brush|brushes|palettes?\b|nail polish|manicure|pedicure|glitter|pigment|eyebrow|eyelash|lashes|perfume|fragrance|cosmetology|beauty product|skincare|skin care|lipstick/i,
    deny: /cake|cupcake|cookie|breakfast|coffee|kitchen|restaurant|wall\b|building|street|landscape|mountain|snow|ski\b/i
  },
  pets: {
    allow: /\bcat\b|\bcats\b|kitten|kittens|\bdog\b|\bdogs\b|puppy|puppies|doggo|feline|canine|\bpet\b|\bpets\b|whisker|paw\b|poodle|retriever|terrier|beagle|tabby/i,
    deny: /lion|tiger|bear|fox|wolf|leopard|panther|cougar|puma|jaguar|safari|zoo|horse|mare|foal|cow|cattle|bull|sheep|goat|llama|alpaca|deer|elk|moose|bison|buffalo|donkey|bird|owl|eagle|hawk|duck|goose|swan|penguin|parrot|fish|catfish|shark|whale|dolphin|seal|otter|walrus|snake|lizard|frog|toad|turtle|tortoise|insect|beetle|butterfly|bee|wasp|spider|scorpion|squirrel|raccoon|badger|ferret|\bbat\b|rabbit|hamster|guinea|livestock|farm|wildlife|tame/i
  },
  gardens: {
    allow: /garden|greenhouse|green house|conservatory|flower bed|garden border|hedge|hedgerow|topiar|rose|patio|courtyard|terrace garden|arbor|arbour|pergola|orchard|allotment|fountain|gazebo|greenhouse/i,
    deny: /wedding|grave|cemetery|tombstone|highway|road\b|traffic|building exterior|roof of|skyscraper|interior room|sofa|bedroom|garden city|letchworth/i
  },
  books: {
    allow: /\bbook\b|\bbooks\b|bookshelf|bookcase|library|reading|pages?\b|novel|paperback|hardcover|manuscript|spines?\b|old books|volumes?\b|bookmark|first edition|antiquarian/i,
    deny: /ticket|flyer|poster|\bsign\b|facebook|booking|notebook app|menu|building|library of|exterior|architecture|shelf of wine|bedroom|interior|camera|page, united states/i
  },
  winter: {
    allow: /snow|snowy|winter|frost|frozen|icicle|blizzard|glacier|iceberg|snowflake|sleet|hoar|snowman|ski|snowboard|icy|\bice\b/i,
    deny: /ice cream|snow cone|snow globe|salt flat|sand|desert|traffic|\bcar\b|building|coffee|sky cream|surf|ocean/i
  },
  drinks: {
    allow: /cocktail|drink|beverage|espresso|coffee|latte|cappuccino|macchiato|\btea\b|matcha|chai|juice|lemonade|smoothie|wine|whisky|whiskey|gin\b|vodka|beer|soda|milkshake|hot chocolate|pour|brew|bar\b|negroni|martini/i,
    deny: /coffee table|coffee bean|coffee plant|field|restaurant interior|building|sign|menu|poster|bartender uniform|bar stool furniture|wine cellar exterior/i
  },
  jewelry: {
    allow: /jewel|jewelry|jewellery|jeweled|jewelled|necklace|earring|bracelet|bangle|pendant|brooch|gemstone|diamond|anklet|tiara|cufflink|signet|cameo|pearl|engagement ring|wedding ring|gold ring|silver ring|gold watch|wristwatch/i,
    deny: /goldfish|boxing|ring road|\bmine\b|wreath|drain|sink|phone|clock tower|chefchaouen|compass|\bcoast\b|canyon|mount|hill|river|lake|deer|gull|bird|\bdog\b|running|trek|street scene|traffic/i
  }
};

function titleAllowed(topic, title) {
  const rule = RULES[topic];
  if (!rule) return true;
  if (rule.deny?.test(title)) return false;
  if (rule.allow && !rule.allow.test(title)) return false;
  return true;
}

const BLOCKED_TITLE =
  /\b(sign|signage|mural|graffiti|logo|poster|billboard|book|magazine|newspaper|screenshot|screen shot|map|diagram|chart|illustration|illustrated|drawing|cartoon|clip ?art|clipart|vector|sticker|postcard|stamp|coin|banknote|document|manuscript|tattoo|font|typography|icon|emblem|flag|banner|cover|album cover|movie poster|film poster|nude|naked|topless|lingerie|underwear|selfie|meme|text message)\b/i;

const TOPIC_HINTS = {
  interiors: /interior|room|living|bedroom|kitchen|furniture|sofa|chair|home|apartment/i,
  architecture: /architect|building|facade|tower|skyscraper|bridge|concrete|city|urban/i,
  ceramics: /ceramic|pottery|clay|vase|bowl|mug|cup|glaze|stoneware|porcelain/i,
  objects: /object|still life|product|chair|lamp|clock|bottle|design|minimal/i,
  botanicals: /plant|flower|leaf|leaves|botanical|garden|green|fern|cactus|stem/i,
  art: /abstract|paint|art|texture|colour|color|sculpture|canvas|brush|pigment/i,
  fashion: /fashion|style|outfit|dress|coat|jacket|denim|wardrobe|model|clothing/i,
  portraits: /portrait|face|people|woman|man|girl|boy|person|studio/i,
  food: /food|breakfast|dinner|lunch|meal|plate|table|bread|coffee|cake|fruit/i,
  ritual: /coffee|tea|candle|meditat|yoga|journal|morning|book|bath|ritual/i,
  travel: /travel|road|trip|journey|adventure|backpack|airport|map|hotel|luggage/i,
  landscapes: /landscape|mountain|forest|valley|field|hill|sunset|sunrise|nature/i,
  water: /ocean|sea|beach|wave|coast|lake|water|surf|shore|island/i,
  desert: /desert|dune|sand|canyon|arid|sahara|rock|mesa|badland/i,
  night: /night|dark|neon|star|moon|midnight|light|city/i,
  street: /street|alley|urban|city|sidewalk|crosswalk|subway|corner/i,
  wildlife: /wildlife|animal|bird|fox|deer|bear|elephant|lion|wolf|owl|fish/i,
  workspace: /workspace|desk|office|studio|work|laptop|computer|notebook|atelier/i,
  autos: /car|auto|motorcycle|vehicle|roadster|drive|dashboard|wheel|garage/i,
  music: /music|concert|vinyl|record|guitar|piano|stage|band|dj|instrument/i,
  sports: /basketball|football|soccer|tennis|run|jog|cycl|skate|surf|climb|swim|gym|workout|athlet|train|boxing|martial|snowboard|stadium|sport|dribbl|volleyball|hockey/i,
  makeup: /make ?-?up|cosmetic|lipstick|mascara|eye|lip|nail|brush|palette|glow|pigment|beauty|perfume|skincare/i,
  pets: /\bcat\b|kitten|\bdog\b|puppy|\bpets?\b|feline|canine|whisker|retriever|terrier|tabby/i,
  gardens: /garden|greenhouse|flower bed|rose|hedge|topiar|patio|courtyard|orchard|pergola/i,
  books: /\bbooks?\b|library|reading|bookshelf|pages|novel|paperback|spine|manuscript/i,
  winter: /snow|winter|frost|ice|frozen|icicle|blizzard|glacier|snowflake/i,
  drinks: /cocktail|drink|coffee|espresso|latte|tea|matcha|wine|juice|lemonade|bar|pour|brew/i,
  jewelry: /jewel|necklace|earring|bracelet|gemstone|pearl|gold|silver|pendant|ring|watch/i
};

const MIN_SHORT_SIDE = 560;
const MIN_ASPECT = 0.6;
const MAX_ASPECT = 1.85;

const ENTITIES = { amp: '&', quot: '"', apos: "'", '#039': "'", ndash: '–', mdash: '—', nbsp: ' ' };

function decode(text) {
  return text.replace(/&([#a-z0-9]+);/gi, (match, code) => ENTITIES[code.toLowerCase()] ?? match);
}

function cleanTitle(raw) {
  const base = raw
    .replace(/^File:/i, '')
    .replace(/\.(jpe?g|png|webp|gif|tiff?)$/i, '')
    .replace(/\(unsplash[^)]*\)/gi, ' ')
    .replace(/unsplash\s+[a-z0-9_-]{5,}/gi, ' ');
  return decode(base)
    .replace(/_/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, '')
    .trim();
}

function stripHtml(html) {
  return decode(String(html ?? '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function commonsSearch(topic, query) {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `incategory:"Images from Unsplash" ${query}`,
    gsrnamespace: '6',
    gsrlimit: '50',
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata|mime',
    iiurlwidth: '960',
    format: 'json',
    formatversion: '2'
  });
  const url = `https://commons.wikimedia.org/w/api.php?${params}`;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'VisualizeSeed/0.1 (prototype corpus builder)' },
        signal: AbortSignal.timeout(45000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.query?.pages ?? [];
      }
      if (res.status === 429 || res.status >= 500) {
        await sleep(10000 + attempt * 10000);
        continue;
      }
      throw new Error(`commons ${res.status}`);
    } catch (error) {
      if (attempt === 5) throw error;
      await sleep(8000);
    }
  }
  return [];
}

function accept(page, topic, seen) {
  const info = page.imageinfo?.[0];
  if (!info?.thumburl) return null;
  if (!/^image\/(jpeg|png|webp)$/.test(info.mime ?? '')) return null;
  const license = info.extmetadata?.LicenseShortName?.value ?? '';
  if (!/^(cc0|public domain|pd)/i.test(license)) return null;
  const width = info.thumbwidth ?? 0;
  const height = info.thumbheight ?? 0;
  if (width < 900 || height < MIN_SHORT_SIDE) return null;
  const aspect = width / height;
  if (aspect < MIN_ASPECT || aspect > MAX_ASPECT) return null;
  const raw = cleanTitle(page.title ?? '');
  if (raw.length < 8 || raw.length > 78) return null;
  if (BLOCKED_TITLE.test(raw)) return null;
  if (!titleAllowed(topic, raw)) return null;
  const key = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (seen.has(key)) return null;
  seen.add(key);
  return {
    topic,
    title: raw.charAt(0).toUpperCase() + raw.slice(1),
    creator: stripHtml(info.extmetadata?.Artist?.value ?? 'Unknown') || 'Unknown',
    license,
    source: 'Wikimedia Commons',
    landingUrl: info.descriptionurl ?? '',
    sourceUrl: info.url ?? '',
    thumbUrl: info.thumburl,
    width,
    height,
    originalWidth: info.width ?? width,
    originalHeight: info.height ?? height
  };
}

function score(candidate, query) {
  const hint = TOPIC_HINTS[candidate.topic];
  let value = 0;
  if (hint?.test(candidate.title)) value += 3;
  if (new RegExp(query.split(/\s+/).join('|'), 'i').test(candidate.title)) value += 2;
  const aspect = candidate.width / candidate.height;
  if (aspect > 0.68 && aspect < 1.45) value += 1;
  if (candidate.title.length >= 12 && candidate.title.length <= 48) value += 1;
  return value;
}

const only = process.argv.find((arg) => arg.startsWith('--topic='))?.split('=')[1];
const dry = process.argv.includes('--dry');

await mkdir(OUT, { recursive: true });
await mkdir(CORPUS, { recursive: true });

let allPrevious = [];
try {
  allPrevious = JSON.parse(await readFile(MANIFEST, 'utf8'));
} catch {
  allPrevious = [];
}
const previous = allPrevious.filter((entry) => titleAllowed(entry.topic, entry.title));
console.log(`relevance gate: keeping ${previous.length}/${allPrevious.length} existing entries`);

const previousByTopic = new Map();
for (const entry of previous) {
  const list = previousByTopic.get(entry.topic) ?? [];
  list.push(entry);
  previousByTopic.set(entry.topic, list);
}
const seen = new Set(
  previous.map((entry) => entry.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
);
const picked = [];

for (const [topic, config] of Object.entries(PLAN)) {
  if (only && topic !== only) continue;
  const keptCount = (previousByTopic.get(topic) ?? []).length;
  const needed = Math.max(0, config.target - keptCount);
  if (!needed) {
    console.log(`${topic}: complete (${keptCount}/${config.target})`);
    continue;
  }
  const buckets = [];
  let found = 0;
  for (const query of config.queries) {
    if (found >= needed * 3) break;
    const pages = await commonsSearch(topic, query);
    const bucket = [];
    for (const page of pages) {
      const candidate = accept(page, topic, seen);
      if (candidate) bucket.push(candidate);
    }
    bucket.sort((a, b) => score(b, query) - score(a, query));
    buckets.push(bucket);
    found += bucket.length;
    await sleep(2000);
  }

  const chosen = [];
  let round = 0;
  while (chosen.length < needed && buckets.some((bucket) => bucket.length > round)) {
    for (const bucket of buckets) {
      const candidate = bucket[round];
      if (candidate && chosen.length < needed) chosen.push(candidate);
    }
    round++;
  }
  picked.push(...chosen);
  console.log(`${topic}: +${chosen.length} new (need ${needed}, have ${keptCount}/${config.target})`);
}

if (dry) {
  console.log(`dry run: ${picked.length} candidates`);
  process.exit(0);
}

const hashName = (text) => {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

let cursor = 0;
let failures = 0;
const manifest = [];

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
  throw new Error('rate limited');
}

async function worker() {
  while (cursor < picked.length) {
    const candidate = picked[cursor++];
    const file = `${candidate.topic}-${hashName(candidate.landingUrl)}.jpg`;
    try {
      const existing = previous.find((entry) => entry.file === file);
      let width = candidate.width;
      let height = candidate.height;
      if (!existing) {
        const buffer = await download(candidate.thumbUrl);
        const meta = await sharp(buffer).metadata();
        if (!meta.width || meta.width < 800) throw new Error(`small ${meta.width}`);
        await writeFile(path.join(OUT, file), buffer);
        width = meta.width;
        height = meta.height ?? height;
        await sleep(120);
      }
      manifest.push({
        file,
        topic: candidate.topic,
        title: candidate.title,
        creator: candidate.creator,
        license: candidate.license,
        source: candidate.source,
        landingUrl: candidate.landingUrl,
        width,
        height
      });
      process.stdout.write('.');
    } catch (error) {
      failures++;
      if (failures < 8) process.stdout.write(`\n[fail] ${candidate.thumbUrl.slice(0, 120)} ${error}\n`);
      process.stdout.write('x');
    }
  }
}
await Promise.all(Array.from({ length: 3 }, worker));

manifest.sort((a, b) => a.topic.localeCompare(b.topic) || a.file.localeCompare(b.file));

const newByTopic = new Map();
for (const entry of manifest) {
  const list = newByTopic.get(entry.topic) ?? [];
  list.push(entry);
  newByTopic.set(entry.topic, list);
}
const merged = [];
for (const [topic, config] of Object.entries(PLAN)) {
  if (only && topic !== only) {
    merged.push(...allPrevious.filter((entry) => entry.topic === topic));
    continue;
  }
  const keys = new Set();
  const entries = [];
  for (const entry of [...(previousByTopic.get(topic) ?? []), ...(newByTopic.get(topic) ?? [])]) {
    if (keys.has(entry.landingUrl)) continue;
    try {
      await access(path.join(OUT, entry.file));
    } catch {
      continue;
    }
    keys.add(entry.landingUrl);
    entries.push(entry);
  }
  merged.push(...entries.slice(0, Math.max(config.target, previousByTopic.get(topic)?.length ?? 0)));
}

async function dhash(file) {
  const buffer = await sharp(file).resize(9, 8, { fit: 'fill' }).grayscale().raw().toBuffer();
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

const kept = [];
const hashes = [];
for (const entry of merged) {
  try {
    const bits = await dhash(path.join(OUT, entry.file));
    if (hashes.some((hash) => hamming(hash, bits) <= 6)) {
      console.log(`\nduplicate skipped: ${entry.file}`);
      continue;
    }
    hashes.push(bits);
    kept.push(entry);
  } catch {
    continue;
  }
}

await writeFile(MANIFEST, JSON.stringify(kept, null, 2));

const byTopic = {};
for (const entry of kept) {
  byTopic[entry.topic] = (byTopic[entry.topic] ?? 0) + 1;
}

const creditLines = ['# Image credits', '', 'All new corpus images are CC0 or public domain, sourced from Wikimedia Commons (Unsplash imports).', ''];
for (const topic of Object.keys(PLAN)) {
  const entries = kept.filter((entry) => entry.topic === topic);
  if (!entries.length) continue;
  creditLines.push(`## ${topic} (${entries.length})`, '');
  for (const entry of entries) {
    creditLines.push(`- ${entry.title} — ${entry.creator} (${entry.license}) — ${entry.landingUrl}`);
  }
  creditLines.push('');
}
await writeFile(CREDITS, creditLines.join('\n'));

console.log(`\n${kept.length} images written to ${path.relative(ROOT, OUT)}`);
console.log(byTopic);
