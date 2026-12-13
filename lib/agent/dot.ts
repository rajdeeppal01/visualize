import type { FeedItem, ProfileSummary } from '@/lib/feed/types';
import { TOPIC_LABEL } from '@/lib/feed/topics';

const HASH_SEED = 'visualize.dot';

function hash(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function pick<T>(items: T[], seed: string): T {
  return items[hash(HASH_SEED + seed) % items.length];
}

function orientation(item: FeedItem): 'portrait' | 'landscape' | 'square-ish' {
  const aspect = item.pin.image.aspect;
  if (aspect < 0.92) return 'portrait';
  if (aspect > 1.08) return 'landscape';
  return 'square-ish';
}

function formatCount(value: number): string {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}m`;
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  return String(value);
}

const LIGHT_PHRASE: Record<string, string> = {
  'low-key': 'low, pooling light',
  moody: 'dim, moody light',
  balanced: 'even, mid-tone light',
  airy: 'soft, airy light',
  'high-key': 'bright, high-key light'
};

const CONTRAST_PHRASE: Record<string, string> = {
  flat: 'gentle contrast',
  balanced: 'measured contrast',
  punchy: 'hard contrast'
};

const HARMONY_PHRASE: Record<string, string> = {
  analogous: 'close neighbours on the wheel',
  near: 'a short step apart on the wheel',
  split: 'a split pair',
  opposite: 'opposite poles on the wheel',
  single: 'one hue doing the whole job'
};

const PLACE_GUESSES: Record<string, string[]> = {
  interiors: ['a room with one generous window', 'a quiet flat with white walls', 'a house that keeps its light low'],
  architecture: ['a building shot from below, just after the sun cleared the roof', 'a modernist slab on a slope'],
  ceramics: ['a potter’s bench beside a north-facing window', 'a shelf in a small studio'],
  objects: ['a still-life table with daylight from the left', 'a plain shelf and a patient afternoon'],
  botanicals: ['a greenhouse at first light', 'a garden border just before the heat'],
  art: ['a gallery with tracked spots', 'a wall that gets one clean shaft of sun'],
  fashion: ['a sunlit courtyard', 'a studio with a single large scrim'],
  portraits: ['a plain room with one soft source', 'the last hour of window light'],
  food: ['a kitchen with daylight coming from the left', 'a long table after the plates went down'],
  ritual: ['a slow morning indoors', 'a corner with a kettle and good light'],
  travel: ['somewhere on a long trip, camera already out', 'a stop that deserved more time'],
  landscapes: ['a coast at low sun', 'a ridge line above the weather', 'open country just before dusk'],
  water: ['a shoreline in the last hour of light', 'a quiet bay at dawn'],
  desert: ['red rock country at dusk', 'a dune field in early light'],
  night: ['a street after dark on a long exposure', 'a city window, lights still on'],
  street: ['a city corner just after rain', 'a crossing at the blue hour'],
  wildlife: ['a long lens at first light', 'a quiet edge where the wild was passing'],
  workspace: ['a studio desk with a big window', 'a maker’s bench mid-project'],
  autos: ['a coastal road, camera set low', 'a garage with the door half open'],
  music: ['a rehearsal room in the afternoon', 'the stage before the room filled up']
};

function placeGuess(item: FeedItem): string {
  const options = PLACE_GUESSES[item.pin.topic] ?? ['somewhere with generous daylight'];
  return pick(options, item.pin.id);
}

function focusSentence(item: FeedItem): string {
  const insight = item.pin.insight;
  const where =
    insight.focus === 'top'
      ? 'the top carries the frame'
      : insight.focus === 'upper'
        ? 'the upper half carries it'
        : insight.focus === 'lower'
          ? 'the weight sits below the midline'
          : 'it sits low in the frame';
  const spread = insight.detail === 'centered' ? 'detail collects in the middle' : 'detail spreads edge to edge';
  return `${spread}, and ${where}.`;
}

function tasteLine(item: FeedItem, profile: ProfileSummary | null): string {
  if (!profile || profile.topTopics.length === 0) {
    return 'I only read what the ranker decided — no secret agenda.';
  }
  const match = profile.topTopics.find((entry) => entry.topic === item.pin.topic);
  if (match) {
    return `That matters right now: ${TOPIC_LABEL[item.pin.topic].toLowerCase()} is ${Math.round(
      match.weight * 100
    )}% of your taste signal.`;
  }
  const strongest = TOPIC_LABEL[profile.topTopics[0].topic].toLowerCase();
  return `It's a step away from your strongest cluster (${strongest}) — that's the mix doing its job.`;
}

function whyAnswer(item: FeedItem, profile: ProfileSummary | null): string {
  return `The feed's reason is “${item.reason.label}.” ${tasteLine(item, profile)}`;
}

function whatAnswer(item: FeedItem): string {
  const tags = item.pin.styleTags.slice(0, 3).join(', ');
  return `“${item.pin.title}” — ${item.pin.description} Filed under ${TOPIC_LABEL[
    item.pin.topic
  ].toLowerCase()}, tagged ${tags}.`;
}

function howAnswer(item: FeedItem): string {
  const insight = item.pin.insight;
  const light = LIGHT_PHRASE[insight.light];
  const contrast = CONTRAST_PHRASE[insight.contrast];
  const source =
    insight.contrast === 'flat'
      ? 'soft and even, the way skylight behaves'
      : 'directional, the way window light or a low sun behaves';
  return `From the pixels: ${light}, a ${insight.warmth} cast, ${contrast}, ${orientation(
    item
  )} crop. ${focusSentence(item)} I can't see the camera, but the light reads ${source}.`;
}

function whereAnswer(item: FeedItem): string {
  return `No location ships with a pin — just pixels. If I had to guess: ${placeGuess(
    item
  )}. A hunch, not a fact.`;
}

function whoAnswer(item: FeedItem): string {
  const creator = item.creator;
  return `${creator.name} (@${creator.handle}). ${creator.bio} ${formatCount(
    creator.followers
  )} followers; ${creator.followed ? 'you follow them' : 'you don’t follow them yet'}.`;
}

function paletteAnswer(item: FeedItem): string {
  const insight = item.pin.insight;
  const poles = insight.colorB ? `${insight.colorA} and ${insight.colorB}` : insight.colorA;
  return `${insight.dominantName} (${item.pin.image.dominant}) is the average. ${poles} are the poles — ${HARMONY_PHRASE[insight.harmony]}.`;
}

function compositionAnswer(item: FeedItem): string {
  const insight = item.pin.insight;
  return `It's a ${orientation(item)} frame and ${insight.detail}. ${focusSentence(item)} The ${
    insight.light
  } light and ${insight.contrast} contrast keep the ${insight.dominantName} legible; that's most of the trick.`;
}

function similarAnswer(item: FeedItem): string {
  return `The lookalikes are grouped right after this pin — visual neighbours first, same topic second. Open one and ask me again; I'll keep up.`;
}

function triviaAnswer(item: FeedItem): string {
  const insight = item.pin.insight;
  const options = [
    `${insight.light} light with ${CONTRAST_PHRASE[insight.contrast]} and a ${insight.warmth} cast.`,
    `It's ${item.pin.image.width}×${item.pin.image.height} — a ${orientation(item)} crop.`,
    `The average colour is ${insight.dominantName}, ${item.pin.image.dominant}.`,
    `Tags: ${item.pin.styleTags.join(', ')}.`,
    `Colour harmony reads as ${HARMONY_PHRASE[insight.harmony]}.`
  ];
  return pick(options, item.pin.id + 'trivia');
}

export function dotAnswer(question: string, item: FeedItem, profile: ProfileSummary | null): string {
  const q = question.toLowerCase().trim();
  if (!q) return whatAnswer(item);
  if (/\b(hi|hey|hello|yo|sup)\b/.test(q) && q.length < 24) {
    return `Hi. I'm Dot — the period at the end of the wordmark, with opinions. Ask me why this pin is here, how it reads, or where it might be.`;
  }
  if (/\bwho (are|r) (you|u)\b|\bwhat do you do\b|\bwhat are you\b/.test(q)) {
    return `I'm Dot. I read this pin's pixels and the feed's written reason — locally, in your browser. No profile leaves this tab.`;
  }
  if (/\bwhy\b|\breason\b|\branked?\b/.test(q)) return whyAnswer(item, profile);
  if (/\bwhere\b|\blocation\b|\bplace\b|\bcountry\b|\bcity\b/.test(q)) return whereAnswer(item);
  if (/\bwho\b|\bmaker\b|\bartist\b|\bphotographer\b|\bcreator\b/.test(q)) return whoAnswer(item);
  if (/\bhow\b|\bshot\b|\bcamera\b|\blens\b|\blight\b|\blit\b|\bexposure\b/.test(q)) return howAnswer(item);
  if (/\bcolou?r\b|\bpalette\b|\bhue\b|\btone\b/.test(q)) return paletteAnswer(item);
  if (/\bwork\b|\bcomposition\b|\bnotice\b|\bdetail\b|\binteresting\b|\bgood\b|\bspecial\b/.test(q)) {
    return compositionAnswer(item);
  }
  if (/\bsimilar\b|\bmore like\b|\bnext\b|\bothers\b|\bneighbou?rs\b/.test(q)) return similarAnswer(item);
  if (/\bsave\b|\bkeep\b|\bshould i\b/.test(q)) {
    return `Save it if it earns a second look — that sharpens the cluster. If you're only admiring the light, leave it; I'll stop showing the family.`;
  }
  if (/\bwhat\b|\babout\b|\btitle\b|\bsubject\b|\bdescribe\b/.test(q)) return whatAnswer(item);
  if (/\b(tell|say|something|fact|trivia|random)\b/.test(q)) return triviaAnswer(item);
  return `I read pixels, not minds. From this frame: ${LIGHT_PHRASE[item.pin.insight.light]}, ${
    item.pin.insight.warmth
  } cast, ${item.pin.insight.dominantName}, ${orientation(item)}. Want the why, the how, or a guess at the where?`;
}

export const DOT_QUESTIONS = [
  { label: 'why this?', question: 'why is this pin here?' },
  { label: 'how was it shot?', question: 'how was this shot?' },
  { label: 'where is this?', question: 'where is this?' },
  { label: 'what works?', question: 'what makes this work?' },
  { label: 'who made it?', question: 'who made this?' }
];

export function dotQuip(item: FeedItem): string {
  const insight = item.pin.insight;
  const topic = TOPIC_LABEL[item.pin.topic].toLowerCase();
  const quips = [
    `${insight.dominantName}. ${insight.light} light. no notes.`,
    `${item.pin.styleTags[0]} and ${item.pin.styleTags[1] ?? 'good bones'} — that's the trick.`,
    `a ${orientation(item)} crop held together by ${insight.dominantName}.`,
    `${topic} doing exactly what ${topic} should.`,
    `${insight.colorA}${insight.colorB ? ` against ${insight.colorB}` : ''}. that's the tension.`,
    `${CONTRAST_PHRASE[insight.contrast]}, ${insight.warmth} cast — quietly held together.`
  ];
  return pick(quips, item.pin.id);
}
