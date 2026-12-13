import type {
  ContractStats,
  Creator,
  FeedItem,
  FeedMeta,
  FeedResponse,
  Pin,
  ProfileSummary,
  Reason,
  SourceId,
  StoredPin,
  TuneState
} from './types';
import { DEFAULT_TUNE } from './types';
import { TOPIC_ALIASES, TOPIC_LABEL } from './topics';
import { getPins, getCreators, getCalibrationIds, toPublicPin } from './data';
import {
  buildTasteEmbedding,
  DEFAULT_EMBEDDING_BLEND,
  embeddingSimilarity,
  getPinEmbedding,
  type ChannelBlend,
  type DualEmbedding
} from './embeddings';
import type { UserRecord } from './store';
import { clamp, cosine, hashNoise, hammingHex } from './util';

const HOUR = 3600000;
const DAY = 86400000;
const HALF_LIFE = 21 * DAY;
const FRESH_WINDOW = 72 * HOUR;
const SESSION_WINDOW = 2 * HOUR;
const HIDE_TTL = 30 * DAY;

// The blend the feed ships with. It is a value, not a literal, because the
// offline replay has to be able to rank the same history against a candidate
// and report which one served the visitor better.
export const DEFAULT_WEIGHTS = {
  interest: 0.4,
  following: 0.14,
  fresh: 0.02,
  trend: 0.1,
  quality: 0.1,
  surprise: 0.12
};

export type RankWeights = Partial<typeof DEFAULT_WEIGHTS>;

interface TasteModel {
  vector: DualEmbedding | null;
  topicAffinity: Map<string, number>;
  seed: StoredPin | null;
  strongDwell: number;
}

interface Scored {
  pin: StoredPin;
  creator: Creator;
  sim: number;
  seedSim: number;
  score: number;
  source: SourceId;
  reason: Reason;
  follow: boolean;
  fresh: boolean;
  seen: boolean;
  seenRecent: boolean;
  trend: number;
}

export interface RankOptions {
  user: UserRecord;
  cursor?: number;
  limit?: number;
  tune?: TuneState;
  q?: string;
  topic?: string | null;
  mode?: 'discover' | 'following';
  exclude?: string[];
  now?: number;
  weights?: RankWeights;
  embeddingBlend?: ChannelBlend;
  extraPins?: StoredPin[];
  extraCreators?: Creator[];
}

function buildTaste(user: UserRecord, pinsById: Map<string, StoredPin>, now = Date.now()): TasteModel {
  const weights = new Map<string, number>();
  const add = (pinId: string, weight: number) => {
    if (!pinsById.has(pinId) || weight <= 0) return;
    weights.set(pinId, (weights.get(pinId) ?? 0) + weight);
  };
  const decay = (ts: number) => Math.pow(0.5, Math.max(0, now - ts) / HALF_LIFE);

  let strongDwell = 0;
  for (const save of user.saves) add(save.pinId, 1.0 * decay(save.ts));
  for (const record of user.dwell) {
    if (record.ms >= 1200) {
      strongDwell++;
      add(record.pinId, Math.min(1.6, record.ms / 3500) * decay(record.ts));
    }
  }
  for (const pinId of user.calibration) add(pinId, 1.3);

  const weightedPins: { pin: StoredPin; weight: number }[] = [];
  const topicAffinity = new Map<string, number>();
  let total = 0;

  for (const [pinId, weight] of weights) {
    const pin = pinsById.get(pinId);
    if (!pin) continue;
    total += weight;
    weightedPins.push({ pin, weight });
    topicAffinity.set(pin.topic, (topicAffinity.get(pin.topic) ?? 0) + weight);
  }

  for (const [topic, weight] of topicAffinity) topicAffinity.set(topic, total ? weight / total : 0);

  let seed: StoredPin | null = null;
  if (user.saves.length) {
    const latest = [...user.saves].sort((a, b) => b.ts - a.ts)[0];
    seed = pinsById.get(latest.pinId) ?? null;
  }
  if (!seed && user.calibration.length) seed = pinsById.get(user.calibration[user.calibration.length - 1]) ?? null;

  return { vector: buildTasteEmbedding(weightedPins), topicAffinity, seed, strongDwell };
}

function matchesQuery(pin: StoredPin, q: string): boolean {
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = [
    pin.title,
    pin.description,
    pin.topic,
    TOPIC_LABEL[pin.topic],
    ...TOPIC_ALIASES[pin.topic],
    pin.creatorName,
    pin.creatorHandle,
    ...pin.styleTags
  ]
    .join(' ')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function isDuplicate(a: StoredPin, b: StoredPin): boolean {
  if (a.image.family && a.image.family === b.image.family) return true;
  if (hammingHex(a.image.dhash, b.image.dhash) <= 6) {
    return cosine(a.image.embedding, b.image.embedding) >= 0.98;
  }
  return false;
}

function visualTasteReason(pin: StoredPin): string {
  const tags = pin.styleTags;
  if (tags.includes('low-light')) return 'Matched to your low-light saves';
  if (tags.includes('high-key')) return 'Bright, like your saves';
  if (tags.includes('warm tones')) return 'In your warm palette';
  if (tags.includes('cool tones')) return 'In your cool palette';
  if (tags.includes('muted')) return 'Same muted palette as your saves';
  return ['Close to your visual taste', 'Similar light to your saves', 'In line with your palette'][
    Math.floor(hashNoise(pin.id) * 3)
  ];
}

function reasonFor(args: {
  source: SourceId;
  pin: StoredPin;
  seed: StoredPin | null;
  q: string;
  hasTaste: boolean;
  topicLoved: boolean;
}): Reason {
  const { source, pin, seed, q, hasTaste, topicLoved } = args;
  const topic = TOPIC_LABEL[pin.topic];
  switch (source) {
    case 'calibration':
      return { code: source, label: 'From your calibration', semantic: true };
    case 'following':
      return { code: source, label: `New from ${pin.creatorName}`, semantic: true };
    case 'visual':
      return {
        code: source,
        label: seed ? `Visually close to “${seed.title}”` : 'Visually close to your saves',
        semantic: true
      };
    case 'interest':
      return {
        code: source,
        label: hasTaste
          ? topicLoved
            ? `More ${topic.toLowerCase()}, like your saves`
            : visualTasteReason(pin)
          : 'Picked for a first look',
        semantic: hasTaste
      };
    case 'trending':
      return { code: source, label: `Saving fast in ${topic.toLowerCase()}`, semantic: true };
    case 'editorial':
      return { code: source, label: 'Editors’ pick', semantic: true };
    case 'fresh':
      return { code: source, label: 'Fresh this week', semantic: false };
    case 'search':
      return { code: source, label: q ? `Matches “${q}”` : 'Search result', semantic: true };
    default:
      return {
        code: 'exploration',
        label: hasTaste ? 'A little outside your usual' : 'A first look while we learn your taste',
        semantic: false
      };
  }
}

function computeContract(
  page: Scored[],
  opts: {
    limit: number;
    follows: number;
    mode: string;
    q: string;
    topic: string | null;
    freshAvailable: number;
    exploreAvailable: number;
    followAvailable: number;
    shortPage: boolean;
  }
): ContractStats {
  const n = Math.max(1, page.length);
  const followCount = page.filter((item) => item.follow).length;
  const freshCount = page.filter((item) => item.fresh).length;
  const exploreCount = page.filter((item) => item.source === 'exploration').length;
  const semanticCount = page.filter((item) => item.reason.semantic).length;
  const creatorCount = new Map<string, number>();
  const topicCount = new Map<string, number>();
  for (const item of page) {
    creatorCount.set(item.pin.creatorId, (creatorCount.get(item.pin.creatorId) ?? 0) + 1);
    topicCount.set(item.pin.topic, (topicCount.get(item.pin.topic) ?? 0) + 1);
  }
  const maxPerCreator = Math.max(0, ...creatorCount.values());
  const maxTopicCount = Math.max(0, ...topicCount.values());
  const maxTopicPct = maxTopicCount / n;
  let duplicatesOnPage = 0;
  for (let i = 0; i < page.length; i++) {
    for (let j = i + 1; j < page.length; j++) {
      if (isDuplicate(page[i].pin, page[j].pin)) duplicatesOnPage++;
    }
  }

  const notes: string[] = [];
  const followFloor = opts.follows >= 3 ? Math.ceil(opts.limit * 0.15) : 0;
  const freshFloor = Math.ceil(opts.limit * 0.1);
  const exploreFloor = Math.ceil(opts.limit * 0.08);
  const scoped = Boolean(opts.q || opts.topic || opts.mode === 'following');

  const semanticRatio = semanticCount / n;
  if (!scoped) {
    if (followFloor > 0 && opts.mode !== 'following') {
      if (opts.followAvailable >= followFloor && followCount < followFloor) {
        notes.push(`Following floor ${followCount}/${followFloor}`);
      } else if (followFloor > opts.followAvailable) {
        notes.push(`Following floor waived: the creator cap allows ${opts.followAvailable} of ${followFloor}`);
      }
    }
    if (opts.freshAvailable >= freshFloor && freshCount < freshFloor) {
      notes.push(`Fresh floor ${freshCount}/${freshFloor}`);
    } else if (freshFloor > opts.freshAvailable) {
      notes.push(`Fresh floor waived: ${opts.freshAvailable} candidates in the band`);
    }
    if (opts.exploreAvailable >= exploreFloor && exploreCount < exploreFloor) {
      notes.push(`Exploration floor ${exploreCount}/${exploreFloor}`);
    } else if (exploreFloor > opts.exploreAvailable) {
      notes.push(`Exploration floor waived: ${opts.exploreAvailable} candidates`);
    }
    if (semanticRatio < 0.6) notes.push(`Semantic reasons ${Math.round(semanticRatio * 100)}%`);
  }
  if (opts.shortPage) notes.push('Short tail: floors are best-effort');
  if (scoped) notes.push('Scoped view: you asked for this slice, so variety caps and floors are lifted');

  const capped =
    scoped || (maxPerCreator <= 2 && maxTopicCount <= Math.max(1, Math.floor(opts.limit * 0.3)));
  const floorsOk =
    (followFloor === 0 || opts.mode === 'following' || opts.followAvailable < followFloor || followCount >= followFloor) &&
    (opts.freshAvailable < freshFloor || freshCount >= freshFloor) &&
    (opts.exploreAvailable < exploreFloor || exploreCount >= exploreFloor) &&
    semanticRatio >= 0.6 - 1e-9;

  return {
    followPct: followCount / n,
    freshPct: freshCount / n,
    maxPerCreator,
    maxTopicPct,
    explorationPct: exploreCount / n,
    semanticPct: semanticCount / n,
    duplicatesOnPage,
    scoped,
    pass: duplicatesOnPage === 0 && capped && (scoped || opts.shortPage || floorsOk),
    notes
  };
}

export function rankFeed(options: RankOptions): FeedResponse {
  const {
    user,
    cursor = 0,
    limit = 24,
    tune = DEFAULT_TUNE,
    q = '',
    topic = null,
    mode = 'discover',
    exclude = []
  } = options;

  const now = options.now ?? Date.now();
  const w = { ...DEFAULT_WEIGHTS, ...(options.weights ?? {}) };
  const blend = options.embeddingBlend ?? DEFAULT_EMBEDDING_BLEND;
  const allPins = options.extraPins?.length ? [...options.extraPins, ...getPins()] : getPins();
  const creators = options.extraCreators?.length ? [...getCreators(), ...options.extraCreators] : getCreators();
  const creatorById = new Map(creators.map((c) => [c.id, c]));
  const pinsById = new Map(allPins.map((p) => [p.id, p]));
  // A library that stops publishing cannot hold a rolling seventy-two hour
  // window against the wall clock, so the fresh band is measured from the
  // newest publication and widens with the corpus's own timeline.
  let newest = allPins[0]?.createdAt ?? now;
  let oldest = newest;
  for (const pin of allPins) {
    if (pin.createdAt > newest) newest = pin.createdAt;
    if (pin.createdAt < oldest) oldest = pin.createdAt;
  }
  const freshWindow = Math.max(FRESH_WINDOW, (newest - oldest) * 0.1);
  const freshClock = Math.min(now, newest);
  const taste = buildTaste(user, pinsById, now);
  const calibration = new Set(getCalibrationIds());
  const followed = new Set(user.follows);
  const scopedIntent = Boolean(q || topic || mode === 'following');
  const hideActive = (key: string) => {
    const ts = user.hiddenAt?.[key];
    return ts === undefined || now - ts < HIDE_TTL;
  };
  const hiddenPins = new Set(user.hiddenPins.filter((id) => hideActive(`pin:${id}`)));
  const hiddenCreators = new Set(user.hiddenCreators.filter((id) => hideActive(`creator:${id}`)));
  const hiddenTopics = new Set<string>(user.hiddenTopics.filter((id) => hideActive(`topic:${id}`)));
  // Hiding a pin takes its visual family with it: the point is to stop that
  // image, not just one row in the database. "Less like this" only hides the pin.
  const hiddenFamilies = new Set((user.hiddenFamilies ?? []).filter((family) => hideActive(`family:${family}`)));
  const excluded = new Set(exclude);
  const excludedPins = allPins.filter((pin) => excluded.has(pin.id));
  const excludedFamilies = new Set(
    excludedPins.map((pin) => pin.image.family).filter((family): family is string => Boolean(family))
  );

  const inScope = allPins.filter((pin) => {
    if (hiddenPins.has(pin.id) || hiddenCreators.has(pin.creatorId) || hiddenTopics.has(pin.topic)) return false;
    if (pin.image.family && hiddenFamilies.has(pin.image.family)) return false;
    if (excluded.has(pin.id)) return false;
    if (pin.image.family && excludedFamilies.has(pin.image.family)) return false;
    if (excludedPins.some((seenPin) => isDuplicate(seenPin, pin))) return false;
    if (mode === 'following' && !followed.has(pin.creatorId)) return false;
    if (topic && pin.topic !== topic) return false;
    if (q && !matchesQuery(pin, q)) return false;
    return true;
  });

  const maxSaveRate = inScope.reduce((max, pin) => Math.max(max, pin.stats.saves / Math.max(1, pin.stats.views)), 0.001);
  const seed = taste.seed;
  const oldestByFamily = new Map<string, string>();
  for (const pin of allPins) {
    if (!pin.image.family) continue;
    const current = oldestByFamily.get(pin.image.family);
    if (!current) oldestByFamily.set(pin.image.family, pin.id);
  }

  const seedSims = new Map<string, number>();
  if (seed) {
    const seedEmb = getPinEmbedding(seed);
    for (const pin of inScope) seedSims.set(pin.id, embeddingSimilarity(seedEmb, getPinEmbedding(pin), blend));
  }
  const sortedSims = [...seedSims.values()].sort((a, b) => b - a);
  const visualCutoff = sortedSims.length ? Math.max(0.2, sortedSims[Math.min(7, sortedSims.length - 1)]) : 1;

  const tasteSims = new Map<string, number>();
  if (taste.vector) {
    for (const pin of inScope) {
      tasteSims.set(pin.id, clamp(embeddingSimilarity(taste.vector, getPinEmbedding(pin), blend), 0, 1));
    }
  }
  const sortedTaste = [...tasteSims.values()].sort((a, b) => a - b);
  const interestCutoff = sortedTaste.length ? sortedTaste[Math.floor(sortedTaste.length * 0.45)] : 0;

  // "Less like this" demotes the cluster, not just the one pin.
  const lessEmbeddings = user.feedback
    .filter((entry) => entry.action === 'less')
    .slice(-50)
    .map((entry) => pinsById.get(entry.pinId))
    .filter((pin): pin is StoredPin => Boolean(pin))
    .map((pin) => getPinEmbedding(pin));

  const rows: Scored[] = [];
  for (const pin of inScope) {
    const creator = creatorById.get(pin.creatorId);
    if (!creator) continue;
    const sim = taste.vector ? (tasteSims.get(pin.id) ?? 0) : 0;
    const seedSim = seedSims.get(pin.id) ?? 0;
    const age = Math.max(0, freshClock - pin.createdAt);
    const follow = followed.has(pin.creatorId);
    const fresh = age <= freshWindow;
    const freshness = clamp(1 - age / freshWindow, 0, 1);
    const saveRate = pin.stats.saves / Math.max(1, pin.stats.views);
    const trend = clamp(saveRate / Math.max(maxSaveRate, 1e-6), 0, 1);
    const quality = pin.editorial ? 1 : clamp(0.3 + (saveRate / Math.max(maxSaveRate, 1e-6)) * 0.7, 0, 1);
    const affinity = taste.topicAffinity.get(pin.topic) ?? 0;
    const surprise = clamp((1 - affinity * 1.8) * (0.85 + hashNoise(pin.id) * 0.15), 0, 1);
    const seenAt = user.seen[pin.id] ?? 0;
    const seenRecent = now - seenAt < SESSION_WINDOW;
    const seen24 = now - seenAt < DAY;

    if (seenRecent && !tune.includeSeen && !scopedIntent) continue;

    // Freshness is a nudge, not a driver: the band holds a fifth of the library
    // and the score spread at the top is narrow, so a weight of 0.05 or more
    // makes recency the real selector and the page a newest-first list.
    let score =
      w.interest * tune.interest * sim +
      w.following * tune.following * (follow ? 1 : 0) +
      w.fresh * tune.fresh * freshness +
      w.trend * trend +
      w.quality * quality +
      w.surprise * tune.surprise * surprise;

    if (seen24 && !tune.includeSeen) score *= 0.15;
    if (pin.image.family && oldestByFamily.get(pin.image.family) !== pin.id) score -= 0.06;
    if (lessEmbeddings.length) {
      const pinEmb = getPinEmbedding(pin);
      const closest = lessEmbeddings.reduce(
        (max, signalEmb) => Math.max(max, embeddingSimilarity(signalEmb, pinEmb, blend)),
        0
      );
      score -= 0.18 * closest;
    }
    score = clamp(score, 0, 1);

    let source: SourceId;
    if (q) source = 'search';
    else if (user.calibration.length > 0 && calibration.has(pin.id)) source = 'calibration';
    else if (follow) source = 'following';
    else if (seed && seedSim >= visualCutoff) source = 'visual';
    else if (pin.editorial) source = 'editorial';
    else if (taste.vector && sim >= interestCutoff) source = 'interest';
    else if (taste.vector && affinity < 0.02 && hashNoise(pin.id + ':explore') < 0.35) source = 'exploration';
    else if (trend >= 0.82) source = 'trending';
    else if (fresh) source = 'fresh';
    else source = 'exploration';

    const reason = reasonFor({
      source,
      pin,
      seed,
      q,
      hasTaste: Boolean(taste.vector),
      topicLoved: affinity >= 0.02
    });

    rows.push({
      pin,
      creator,
      sim,
      seedSim,
      score,
      source,
      reason,
      follow,
      fresh,
      seen: Boolean(seenAt),
      seenRecent,
      trend
    });
  }

  rows.sort((a, b) => b.score - a.score || a.pin.id.localeCompare(b.pin.id));

  const offset = Math.max(0, cursor);
  const available = offset > 0 ? rows.slice(offset) : rows;
  // The caps are discovery-page variety rules. On a view the visitor narrowed
  // on purpose — a topic chip, a search, the Following tab — the concentration
  // they would suppress is the thing that was asked for, so they lift there and
  // the page fills instead of truncating to four cards.
  const creatorCap = scopedIntent ? Infinity : 2;
  const topicCap = scopedIntent ? Infinity : Math.max(1, Math.floor(limit * 0.3));
  const selected: Scored[] = [];
  const selectedIds = new Set<string>();
  const creatorCounts = new Map<string, number>();
  const topicCounts = new Map<string, number>();
  const pickedPins: StoredPin[] = [];

  const fits = (candidate: Scored): boolean => {
    if (selected.length >= limit) return false;
    if ((creatorCounts.get(candidate.pin.creatorId) ?? 0) >= creatorCap) return false;
    if ((topicCounts.get(candidate.pin.topic) ?? 0) >= topicCap) return false;
    for (const picked of pickedPins) {
      if (isDuplicate(picked, candidate.pin)) return false;
    }
    return true;
  };

  const add = (candidate: Scored) => {
    selected.push(candidate);
    selectedIds.add(candidate.pin.id);
    creatorCounts.set(candidate.pin.creatorId, (creatorCounts.get(candidate.pin.creatorId) ?? 0) + 1);
    topicCounts.set(candidate.pin.topic, (topicCounts.get(candidate.pin.topic) ?? 0) + 1);
    pickedPins.push(candidate.pin);
  };

  const fill = (predicate: (candidate: Scored) => boolean, target: number) => {
    if (target <= 0) return;
    let count = selected.filter(predicate).length;
    for (const candidate of available) {
      if (count >= target || selected.length >= limit) break;
      if (selectedIds.has(candidate.pin.id) || !predicate(candidate) || !fits(candidate)) continue;
      add(candidate);
      count++;
    }
  };

  const followFloor = user.follows.length >= 3 ? Math.ceil(limit * 0.15) : 0;
  const freshFloor = Math.ceil(limit * 0.1);
  const exploreFloor = Math.ceil(limit * 0.08);

  if (mode === 'discover') fill((c) => c.follow, followFloor);
  fill((c) => c.fresh, freshFloor);
  fill((c) => c.source === 'exploration', exploreFloor);

  for (const candidate of available) {
    if (selected.length >= limit) break;
    if (selectedIds.has(candidate.pin.id) || !fits(candidate)) continue;
    add(candidate);
  }

  // MMR reorder to spread visual similarity without changing the page's composition.
  const lambda = clamp((tune.diversity - 1) * 0.35 + 0.25, 0, 0.6);
  const scores = selected.map((item) => item.score);
  const minScore = Math.min(...scores);
  const maxScore = Math.max(...scores);
  const normScore = (value: number) => (maxScore - minScore < 1e-9 ? 0.5 : (value - minScore) / (maxScore - minScore));

  const ordered: Scored[] = [];
  const remaining = [...selected];
  if (remaining.length) ordered.push(remaining.shift()!);
  while (remaining.length) {
    let bestIndex = 0;
    let bestUtility = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      let maxSim = 0;
      let sameCreator = 0;
      for (const placed of ordered) {
        maxSim = Math.max(
          maxSim,
          embeddingSimilarity(getPinEmbedding(placed.pin), getPinEmbedding(remaining[i].pin), blend)
        );
        if (placed.pin.creatorId === remaining[i].pin.creatorId) sameCreator++;
      }
      const utility =
        (1 - lambda) * normScore(remaining[i].score) - lambda * maxSim - 0.1 * sameCreator;
      if (utility > bestUtility) {
        bestUtility = utility;
        bestIndex = i;
      }
    }
    ordered.push(remaining.splice(bestIndex, 1)[0]);
  }

  const page = ordered;

  const freshAvailable = available.filter((row) => row.fresh).length;
  const exploreAvailable = available.filter((row) => row.source === 'exploration').length;
  // Two pins per maker is a hard cap, so four followed makers can never fill a
  // seven-slot following floor. Measuring that ceiling is what lets the contract
  // call the shortfall arithmetic rather than a failure.
  const followPool = new Map<string, number>();
  for (const row of available) {
    if (row.follow) followPool.set(row.pin.creatorId, (followPool.get(row.pin.creatorId) ?? 0) + 1);
  }
  const followAvailable = [...followPool.values()].reduce((sum, count) => sum + Math.min(count, creatorCap), 0);
  const contract = computeContract(page, {
    limit,
    follows: user.follows.length,
    mode,
    q,
    topic,
    freshAvailable,
    exploreAvailable,
    followAvailable,
    shortPage: page.length < limit
  });

  const sourceMix: Record<string, number> = {};
  for (const item of page) sourceMix[item.source] = (sourceMix[item.source] ?? 0) + 1;
  for (const key of Object.keys(sourceMix)) sourceMix[key] = Math.round((sourceMix[key] / Math.max(1, page.length)) * 100) / 100;

  const items: FeedItem[] = page.map((row) => ({
    pin: toPublicPin(row.pin),
    creator: { ...row.creator, followed: row.follow },
    reason: row.reason,
    source: row.source,
    seen: row.seen,
    score: Math.round(row.score * 1000) / 1000
  }));

  const total = rows.length;
  // Quota floors and creator/topic caps make the page scan past `offset + limit`,
  // so the cursor must resume after the furthest row used or pages overlap.
  const rowPosition = new Map(rows.map((row, index) => [row.pin.id, index]));
  let consumed = offset;
  for (const row of page) {
    const index = rowPosition.get(row.pin.id);
    if (index !== undefined) consumed = Math.max(consumed, index + 1);
  }
  const nextCursor = consumed < rows.length ? String(consumed) : null;

  const profile = buildProfile(user, taste);
  const meta: FeedMeta = { nextCursor, total, sourceMix, contract };

  return { items, meta, profile };
}

export function buildProfile(user: UserRecord, taste?: TasteModel): ProfileSummary {
  const model =
    taste ??
    buildTaste(
      user,
      new Map(getPins().map((p) => [p.id, p]))
    );
  const topTopics = [...model.topicAffinity.entries()]
    .filter(([, weight]) => weight > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([topic, weight]) => ({
      topic: topic as ProfileSummary['topTopics'][number]['topic'],
      label: TOPIC_LABEL[topic as keyof typeof TOPIC_LABEL] ?? topic,
      weight: Math.round(weight * 100) / 100
    }));
  const readiness = clamp(
    user.saves.length * 0.07 +
      user.calibration.length * 0.05 +
      user.follows.length * 0.04 +
      model.strongDwell * 0.02,
    0,
    1
  );
  return {
    readiness: Math.round(readiness * 100) / 100,
    topTopics,
    follows: user.follows.length,
    saves: user.saves.length,
    calibrated: user.calibration.length > 0
  };
}

export function similarPins(
  pinId: string,
  limit: number,
  user: UserRecord,
  extraPins?: StoredPin[]
): { pin: Pin; like: StoredPin[] } | null {
  const allPins = extraPins?.length ? [...extraPins, ...getPins()] : getPins();
  const base = allPins.find((pin) => pin.id === pinId);
  if (!base) return null;
  const now = Date.now();
  const hideActive = (key: string) => {
    const ts = user.hiddenAt?.[key];
    return ts === undefined || now - ts < HIDE_TTL;
  };
  const hiddenPins = new Set(user.hiddenPins.filter((id) => hideActive(`pin:${id}`)));
  const hiddenCreators = new Set(user.hiddenCreators.filter((id) => hideActive(`creator:${id}`)));
  const hiddenTopics = new Set<string>(user.hiddenTopics.filter((id) => hideActive(`topic:${id}`)));
  const hiddenFamilies = new Set((user.hiddenFamilies ?? []).filter((family) => hideActive(`family:${family}`)));
  const baseEmb = getPinEmbedding(base);
  const scored = allPins
    .filter(
      (pin) =>
        pin.id !== base.id &&
        !hiddenPins.has(pin.id) &&
        !hiddenCreators.has(pin.creatorId) &&
        !hiddenTopics.has(pin.topic) &&
        !(pin.image.family && hiddenFamilies.has(pin.image.family))
    )
    .map((pin) => ({ pin, sim: embeddingSimilarity(baseEmb, getPinEmbedding(pin), DEFAULT_EMBEDDING_BLEND) }))
    .sort((a, b) => b.sim - a.sim)
    .filter(({ pin }) => !isDuplicate(base, pin));

  // Lead with the pin's own subject, then widen to visual neighbours from
  // other categories. The first half stays close; the rest broadens.
  const related = scored.filter(({ pin }) => pin.topic === base.topic);
  const wider = scored.filter(({ pin }) => pin.topic !== base.topic);
  const closeQuota = Math.ceil(limit / 2);
  const picked = [
    ...related.slice(0, closeQuota),
    ...wider.slice(0, Math.max(0, limit - Math.min(closeQuota, related.length))),
    ...related.slice(closeQuota)
  ].slice(0, limit);

  return { pin: toPublicPin(base), like: picked.map(({ pin }) => pin) };
}

export function calibrationPins(): { pin: Pin; creator: Creator }[] {
  const pinsById = new Map(getPins().map((p) => [p.id, p]));
  const creatorById = new Map(getCreators().map((c) => [c.id, c]));
  return getCalibrationIds()
    .map((id) => pinsById.get(id))
    .filter((pin): pin is StoredPin => Boolean(pin))
    .map((pin) => ({ pin: toPublicPin(pin), creator: creatorById.get(pin.creatorId)! }));
}
