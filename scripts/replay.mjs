// Offline replay: fold the event log back into visitors with the production
// reducers, re-rank the moments the app actually made a choice, and score those
// pages against what the visitor did next.
//
//   npm run replay                                  # the shipped weights
//   npm run replay -- --show                        # per-visitor detail
//   npm run replay -- --visitors 20 --stride 12
//   npm run replay -- --tune "fresh 0.05:fresh=0.05"
//
// Roadmap item one: a ranking change is measured, not argued. Every number here
// is checked against a future the visitor already lived.
//
// The last table is the launch gate. SPEC §6's guardrails are computed per blend
// and each row is told ship or die by "ship nothing that lifts saves while
// failing two guardrails" — rest-window repeats, topic mix, maker mix, contract
// failures and regret, on the pages the blend would actually have served.
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register(pathToFileURL(path.join(process.cwd(), 'scripts/ts-load.mjs')).href, { parent: import.meta.url });
const { applyEvent } = await import('../lib/feed/state.ts');
const { rankFeed, DEFAULT_WEIGHTS } = await import('../lib/feed/rank.ts');
const data = await import('../lib/feed/data.ts');
const pinById = new Map(data.getPins().map((pin) => [pin.id, pin]));

const arg = (name, fallback) => {
  const index = process.argv.indexOf('--' + name);
  const value = process.argv[index + 1];
  return index > -1 && value && !value.startsWith('--') ? value : fallback;
};
const flag = (name) => process.argv.includes('--' + name);

const EVENTS_FILE = path.join(process.cwd(), arg('events', 'data/events.jsonl'));
const VISITORS = Number.parseInt(arg('visitors', '12'), 10) || 12;
const STRIDE = Number.parseInt(arg('stride', '24'), 10) || 24;
const PAGE = Number.parseInt(arg('limit', '24'), 10) || 24;
const MAX_POINTS = Number.parseInt(arg('points', '6'), 10) || 6;
const MINUTE = 60000;
const HOUR = 3600000;
const LOOKAHEAD = 7 * 24 * HOUR;
const SESSION_GAP = 30 * MINUTE;

// The log mixes real browser sessions with everything the UI harness and the
// contract suite have ever driven. Only ids the client generated are visitors.
const REAL_UID = /^u_[a-z0-9]{12,}$/;

function readEvents() {
  const raw = fs.readFileSync(EVENTS_FILE, 'utf8').split('\n');
  const events = [];
  let broken = 0;
  for (const line of raw) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      broken++;
      continue;
    }
    if (event && event.uid && typeof event.ts === 'number') events.push(event);
    else broken++;
  }
  return { events, broken };
}

function blankVisitor(uid, ts) {
  return {
    uid,
    createdAt: ts,
    updatedAt: ts,
    sessionId: '',
    follows: [],
    calibration: [],
    calibrationSkipped: false,
    saves: [],
    dwell: [],
    hiddenPins: [],
    hiddenCreators: [],
    hiddenTopics: [],
    hiddenFamilies: [],
    hiddenAt: {},
    seen: {},
    feedback: []
  };
}

const median = (values) => {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : NaN);
const pct = (value) => (Number.isFinite(value) ? (100 * value).toFixed(1) + '%' : '—');

// SPEC §6 guardrails, so a red column can be argued with rather than squinted
// at. Two come from outside: the contract has to be perfect and the rest window
// is a promise. The other two are measured off the shipped blend on this corpus
// (29 unscoped pages, 696 slots, 20 visitors) with a margin around that, because
// a limit the product itself already fails is a limit that was invented, not
// observed:
//   topic mix   0.80 per page, about 14 topics in 24 slots; every blend tried
//               lands 0.735–0.811, so 0.70 is roughly eight distinct topics
//   maker mix   0.78 per page, about 18 makers in 24 slots; every blend tried
//               lands 0.73–0.79, so 0.65 is at least 15 makers on a page
//   rest-repeat 0.000 — the seen filter is a hard invariant, so this rail is a
//               regression tripwire, not a budget to spend
// Both variety numbers hold across sample sizes (0.79/0.76 on twelve judged
// pages, 0.80/0.78 on twenty-nine), which is the reason they are per-page means
// and not one figure pooled over the run: pooled, the same blend reads 0.17 on
// a single page and 0.38 on twenty-nine, and the limit would be judging the
// sample, not the ranking.
// SPEC §6 names creator concentration as a Gini, and a Gini is the one measure
// that cannot do this job: a page where every maker has hit the two-per-creator
// cap scores 0.00, the same as a page with one maker per slot, which is exactly
// the domination the rail exists to catch. Maker mix asks the same question in a
// form the cap cannot hide inside.
const LIMITS = {
  contract: 1, // every page passes, or the run is not a candidate
  exposure: 0.02, // rest-window repeats on a page nobody narrowed
  topicMix: 0.7, // topic entropy measured against the page's own length
  makerMix: 0.65, // share of the page coming from distinct makers
  regret: 0.02 // slots later hidden or pushed down by the same visitor
};
const VARIETY_FLOOR = 8; // a half-rendered page has no variety to judge
const RAIL_COL = 16;

/**
 * Topic entropy normalised by the length of the page rather than by how many
 * topics appear on it. Divided by log(topic count), a page of two evenly split
 * topics scores a perfect 1.00 — the opposite of what a variety rail is for.
 */
function topicMix(counts) {
  const total = counts.reduce((sum, value) => sum + value, 0);
  if (total < 2) return 0;
  let h = 0;
  for (const value of counts) {
    const share = value / total;
    h -= share * Math.log(share);
  }
  return h / Math.log(total);
}

/** 1 when every slot on the page comes from a different maker. */
function makerMix(counts) {
  const total = counts.reduce((sum, value) => sum + value, 0);
  return total ? counts.length / total : NaN;
}

const tally = (items, keyOf) => {
  const counts = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (key === undefined) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.values()];
};

function addSignal(map, pinId, ts) {
  if (!pinId) return;
  const list = map.get(pinId) ?? [];
  list.push(ts);
  map.set(pinId, list);
}

// What the visitor told the feed about each pin and each maker, with the
// timestamps that made it true.
function labelEvents(events) {
  const liked = new Map();
  const disliked = new Map();
  const dislikedCreators = new Map();
  let calibrateTs = 0;
  for (const event of events) {
    const meta = event.meta ?? {};
    const action = meta.action;
    if (event.type === 'calibrate' && !meta.skip) calibrateTs = Math.max(calibrateTs, event.ts);
    if (
      event.type === 'save' ||
      event.type === 'more_like' ||
      event.type === 'open' ||
      action === 'save' ||
      action === 'more'
    ) {
      addSignal(liked, event.pinId, event.ts);
    } else if (event.type === 'dwell' && (Number(event.dwellMs) || 0) >= 1200) {
      addSignal(liked, event.pinId, event.ts);
    } else if (event.type === 'hide' || event.type === 'less_like' || action === 'hide' || action === 'less') {
      addSignal(disliked, event.pinId, event.ts);
      if ((event.type === 'hide' || action === 'hide') && meta.scope === 'creator') {
        const creatorId = meta.creatorId ?? pinById.get(event.pinId)?.creatorId;
        if (creatorId) addSignal(dislikedCreators, creatorId, event.ts);
      }
    }
  }
  return { liked, disliked, dislikedCreators, calibrateTs };
}

function sessionsOf(events) {
  const out = [];
  let current = null;
  for (const event of events) {
    const key = event.sessionId || 'no-session';
    if (!current || current.key !== key || event.ts - current.end > SESSION_GAP) {
      current = { key, start: event.ts, end: event.ts, impressions: 0, closed: false };
      out.push(current);
    }
    current.end = event.ts;
    if (event.type === 'impression') current.impressions++;
    if (event.type === 'close') current.closed = true;
  }
  return out;
}

// One pass over a visitor: fold state, snapshot the moments the app chose a
// page, and measure the log's own behaviour, which no weight change affects.
function prepare(events) {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  const signals = labelEvents(sorted);
  const points = [];
  const user = blankVisitor(sorted[0].uid, sorted[0].ts);

  let lastSession = null;
  let sincePoint = 0;
  let impressions = 0;
  let reshown = 0;
  let distinct = 0;
  let opens = 0;
  let fastSkips = 0;
  let hides = 0;
  const openAt = new Map();
  const impressed = new Set();

  for (const event of sorted) {
    const newSession = Boolean(event.sessionId) && event.sessionId !== lastSession;

    // A snapshot is taken before the event folds in: the app chose this page
    // knowing only what came before it.
    if (event.type === 'impression' && points.length < MAX_POINTS && (sincePoint >= STRIDE || lastSession !== null && newSession && sincePoint > 0)) {
      points.push({ ts: event.ts, user: structuredClone(user), q: '' });
      sincePoint = 0;
    } else if (event.type === 'search' && event.meta?.q && points.length < MAX_POINTS && sincePoint >= STRIDE) {
      points.push({ ts: event.ts, user: structuredClone(user), q: String(event.meta.q) });
      sincePoint = 0;
    }

    if (event.type === 'impression' && event.pinId) {
      impressions++;
      sincePoint++;
      if (event.sessionId) lastSession = event.sessionId;
      if (!impressed.has(event.pinId)) {
        impressed.add(event.pinId);
        distinct++;
      }
      const seenBefore = user.seen[event.pinId] ?? 0;
      // Folded from the log this pin was already shown, yet the live app served
      // it again. A lost write to seen[] does that as surely as a ranker bug.
      if (seenBefore && event.ts - seenBefore < 2 * HOUR && event.surface !== 'similar') reshown++;
    }

    if (event.type === 'open' && event.pinId) {
      opens++;
      openAt.set(event.pinId, event.ts);
    }
    if (event.type === 'close' && event.pinId) {
      const at = openAt.get(event.pinId);
      // Under 300ms is not a look, it is a mis-click — the guardrail SPEC §6
      // calls fast-skip and nothing else in the pipeline sees it.
      if (at !== undefined && event.ts - at < 300) fastSkips++;
      openAt.delete(event.pinId);
    }
    if (event.type === 'hide') hides++;

    applyEvent(user, event, event.ts);
  }

  return {
    uid: sorted[0].uid,
    events: sorted.length,
    signals,
    points,
    impressed,
    log: { impressions, reshown, distinct, opens, fastSkips, hides, sessions: sessionsOf(sorted) }
  };
}

const cameAfter = (map, pinId, ts) => {
  const list = map.get(pinId);
  if (!list) return false;
  return list.some((signalTs) => signalTs > ts && signalTs - ts <= LOOKAHEAD);
};

// Score one visitor's snapshots under one weight blend.
function measure(visitor, weights) {
  let pages = 0;
  let slots = 0;
  let engaged = 0;
  let regret = 0;
  let passed = 0;
  const ranks = [];
  const notes = new Map();
  let preSlots = 0;
  let preEngaged = 0;
  let postSlots = 0;
  let postEngaged = 0;
  let varietyPages = 0;
  let unscopedSlots = 0;
  let repeat = 0;
  let topicSum = 0;
  let makerSum = 0;

  for (const point of visitor.points) {
    const response = rankFeed({ user: point.user, limit: PAGE, now: point.ts, q: point.q, weights });
    const ids = response.items.map((item) => item.pin.id);
    if (!ids.length) continue;
    pages++;
    slots += ids.length;
    const beforeCalibration = visitor.signals.calibrateTs && point.ts < visitor.signals.calibrateTs;

    ids.forEach((id, index) => {
      if (cameAfter(visitor.signals.liked, id, point.ts)) {
        engaged++;
        ranks.push(index + 1);
        if (beforeCalibration) preEngaged++;
        else postEngaged++;
      }
      const creatorId = pinById.get(id)?.creatorId;
      if (cameAfter(visitor.signals.disliked, id, point.ts) || cameAfter(visitor.signals.dislikedCreators, creatorId, point.ts)) {
        regret++;
      }
    });
    if (beforeCalibration) preSlots += ids.length;
    else postSlots += ids.length;

    const contract = response.meta.contract;
    if (contract.pass) passed++;
    // Concentration and rest-window rules are Discover-page rules. On a view the
    // visitor narrowed on purpose, a page of one topic is what they asked for.
    if (!contract.scoped && ids.length >= VARIETY_FLOOR) {
      varietyPages++;
      unscopedSlots += ids.length;
      for (const id of ids) {
        const seenAt = point.user.seen[id] ?? 0;
        if (seenAt && point.ts - seenAt < 2 * HOUR) repeat++;
      }
      topicSum += topicMix(tally(ids, (id) => pinById.get(id)?.topic));
      makerSum += makerMix(tally(ids, (id) => pinById.get(id)?.creatorId));
    }
    for (const note of contract.notes) {
      const key = note.replace(/\d+/g, 'n');
      notes.set(key, (notes.get(key) ?? 0) + 1);
    }
  }

  return {
    pages,
    slots,
    pass: pages ? passed / pages : NaN,
    engaged: slots ? engaged / slots : NaN,
    regret: slots ? regret / slots : NaN,
    top6: ranks.length ? ranks.filter((rank) => rank <= 6).length / ranks.length : NaN,
    pre: preSlots ? preEngaged / preSlots : NaN,
    post: postSlots ? postEngaged / postSlots : NaN,
    exposure: unscopedSlots ? repeat / unscopedSlots : NaN,
    topicMix: varietyPages ? topicSum / varietyPages : NaN,
    makerMix: varietyPages ? makerSum / varietyPages : NaN,
    varietyPages,
    unscopedSlots,
    repeat,
    topicSum,
    makerSum,
    notes
  };
}

function parseWeights(spec) {
  const out = {};
  for (const part of spec.split(',')) {
    const [key, value] = part.split('=');
    if (!(key in DEFAULT_WEIGHTS)) {
      throw new Error(`unknown weight "${key}" — the blend is ${Object.keys(DEFAULT_WEIGHTS).join(', ')}`);
    }
    out[key] = Number.parseFloat(value);
  }
  return out;
}

const configs = [{ name: 'shipped', weights: undefined }];
for (let index = 0; index < process.argv.length; index++) {
  if (process.argv[index] !== '--tune') continue;
  const spec = process.argv[index + 1] ?? '';
  const separator = spec.indexOf(':');
  const body = separator > -1 ? spec.slice(separator + 1) : spec;
  const name = separator > -1 ? spec.slice(0, separator) : 'candidate ' + configs.length;
  configs.push({ name, weights: parseWeights(body) });
}

const { events, broken } = readEvents();
const byUid = new Map();
for (const event of events) {
  if (!REAL_UID.test(event.uid)) continue;
  if (!byUid.has(event.uid)) byUid.set(event.uid, []);
  byUid.get(event.uid).push(event);
}
const realEvents = [...byUid.values()].reduce((sum, list) => sum + list.length, 0);

// Longest sessions first: one long visit tells the harness more than twelve
// visitors who loaded a page and left.
const chosen = [...byUid.entries()]
  .sort((a, b) => b[1].length - a[1].length)
  .slice(0, VISITORS)
  .map(([uid, list]) => prepare(list));

console.log('\nreplay: ' + EVENTS_FILE);
console.log(
  `  ${events.length} events read (${broken} unusable lines). ${events.length - realEvents} of them came from ` +
    `the UI harness and the contract suite, not people, so they are excluded: ${chosen.length} real visitors, ` +
    `${chosen.reduce((sum, visitor) => sum + visitor.events, 0)} events replayed.`
);

const visitMinutes = [];
let decidedPages = 0;
for (const visitor of chosen) {
  decidedPages += visitor.points.length;
  for (const session of visitor.log.sessions) {
    if (session.impressions > 2) visitMinutes.push((session.end - session.start) / MINUTE);
  }
}
// Pooled, not averaged per visitor: a two-page visitor and a seven-hundred-page
// visitor would otherwise count the same.
const visitImpressions = chosen.reduce((sum, visitor) => sum + visitor.log.impressions, 0);
const visitReshown = chosen.reduce((sum, visitor) => sum + visitor.log.reshown, 0);
const visitDistinct = chosen.reduce((sum, visitor) => sum + visitor.log.distinct, 0);
const reshowByVisitor = chosen
  .filter((visitor) => visitor.log.reshown > 0)
  .map((visitor) => `${visitor.uid} ${visitor.log.reshown}`)
  .join(', ');
const closedShare = mean(
  chosen.flatMap((v) => v.log.sessions.filter((s) => s.impressions > 2).map((s) => (s.closed ? 1 : 0)))
);
console.log(
  `  ${decidedPages} decision points re-ranked. Median visit ${median(visitMinutes).toFixed(1)} minutes over ` +
    `${visitMinutes.length} visits that looked like visits; ${pct(closedShare)} of them ended by closing a pin.`
);
console.log(
  `  the log itself, whatever the ranker believes: ${visitReshown} of ${visitImpressions} impressions ` +
    `(${pct(visitImpressions ? visitReshown / visitImpressions : NaN)}) were pins already seen inside the ` +
    `two-hour rest window; ${pct(visitImpressions ? visitDistinct / visitImpressions : NaN)} of impressions ` +
    `were a pin this visitor had not seen before.`
);
if (visitReshown) {
  console.log(
    `  rest-window breaks came from: ${reshowByVisitor}. A seen pin can only come back if seen[] was ` +
      `missing when the page was ranked, and until the writer lock the local store lost whole records ` +
      `to any other process writing it. npm run contract pins that shut.`
  );
}

const rows = configs.map((config) => {
  const per = chosen.map((visitor) => measure(visitor, config.weights)).filter((row) => row.pages > 0);
  const pages = per.reduce((sum, row) => sum + row.pages, 0);
  const slots = per.reduce((sum, row) => sum + row.slots, 0);
  // A visitor with no engagement evidence at all has nothing to average, and
  // one NaN must not delete the whole column.
  const weighted = (key) => {
    let value = 0;
    let weight = 0;
    for (const row of per) {
      if (!Number.isFinite(row[key])) continue;
      value += row[key] * row.slots;
      weight += row.slots;
    }
    return weight ? value / weight : NaN;
  };
  const notes = new Map();
  for (const row of per) for (const [note, count] of row.notes) notes.set(note, (notes.get(note) ?? 0) + count);
  // Pooled over the pages that can show a variety failure at all, so a search
  // page never dilutes the concentration of a Discover page.
  const varietyPages = per.reduce((sum, row) => sum + row.varietyPages, 0);
  const unscopedSlots = per.reduce((sum, row) => sum + row.unscopedSlots, 0);
  return {
    name: config.name,
    weights: config.weights,
    pages,
    pass: per.length ? per.reduce((sum, row) => sum + row.pass * row.pages, 0) / pages : NaN,
    engaged: weighted('engaged'),
    regret: weighted('regret'),
    top6: weighted('top6'),
    pre: weighted('pre'),
    post: weighted('post'),
    varietyPages,
    unscopedSlots,
    exposure: unscopedSlots ? per.reduce((sum, row) => sum + row.repeat, 0) / unscopedSlots : NaN,
    topicMix: varietyPages ? per.reduce((sum, row) => sum + row.topicSum, 0) / varietyPages : NaN,
    makerMix: varietyPages ? per.reduce((sum, row) => sum + row.makerSum, 0) / varietyPages : NaN,
    notes: [...notes].sort((a, b) => b[1] - a[1]).slice(0, 3)
  };
});

const base = rows[0];
const delta = (value, baseline) => {
  if (!Number.isFinite(value) || !Number.isFinite(baseline)) return '';
  const shift = 100 * (value - baseline);
  return ` (${shift >= 0 ? '+' : ''}${shift.toFixed(1)}pt)`;
};

// Both tables print candidate names straight from --tune, so the name column is
// sized from what has to fit and every header is built with the same padding as
// the cells under it. A hand-spaced header drifts the moment a column changes.
const NAME_COL = Math.max(13, ...rows.map((row) => row.name.length + 2));

// Deltas only go on the first three columns: a "(+1.2pt)" is longer than the
// field it sits in, so a delta on every column would push the table sideways.
const OUTCOME_COLS = [
  { label: 'contract', width: 15, delta: true },
  { label: 'engaged', width: 14, delta: true },
  { label: 'regret', width: 13, delta: true },
  { label: 'engaged ≤6', width: 14 },
  { label: 'pre-calib', width: 12 },
  { label: 'post-calib', width: 13 }
];
const outcomeCells = (row) => {
  const values = [row.pass, row.engaged, row.regret, row.top6, row.pre, row.post];
  const baseline = [base.pass, base.engaged, base.regret, base.top6, base.pre, base.post];
  const own = row === base;
  return OUTCOME_COLS.map(
    (col, index) =>
      ('  ' +
        pct(values[index]) +
        (own || !col.delta ? '' : delta(values[index], baseline[index]))).padStart(col.width)
  );
};

console.log('\n  pages judged against what the visitor did next, within seven days:');
console.log(
  '  ' + '-'.repeat(NAME_COL + 5 + OUTCOME_COLS.reduce((sum, col) => sum + col.width, 0))
);
console.log(
  '  ' +
    'config'.padEnd(NAME_COL) +
    'pages'.padStart(5) +
    OUTCOME_COLS.map((col) => ('  ' + col.label).padStart(col.width)).join('')
);
for (const row of rows) {
  console.log(
    '  ' + row.name.padEnd(NAME_COL) + String(row.pages).padStart(5) + outcomeCells(row).join('')
  );
  if (row.weights) console.log('    → ' + Object.entries(row.weights).map(([key, value]) => `${key}=${value}`).join(', '));
  if (row.notes.length) console.log('    contract notes: ' + row.notes.map(([note, count]) => `${note} ×${count}`).join(' | '));
}

const servedHides = chosen.reduce((sum, visitor) => sum + visitor.log.hides, 0);
const servedOpens = chosen.reduce((sum, visitor) => sum + visitor.log.opens, 0);
const servedFast = chosen.reduce((sum, visitor) => sum + visitor.log.fastSkips, 0);
console.log(
  '\n  the traffic that already happened, which no weight change moves: hide rate ' +
    `${pct(visitImpressions ? servedHides / visitImpressions : NaN)} of impressions, ` +
    `${servedFast} fast skips of ${servedOpens} opens under 300ms.`
);

// The evidence under the rails. A page can be judged against a visitor's future
// only if that visitor had a future worth judging, and a rail with nothing to
// measure has to be reported as unknown, not as a pass.
const engagedSignals = chosen.reduce((sum, visitor) => sum + visitor.signals.liked.size, 0);
const rejectionSignals = chosen.reduce((sum, visitor) => sum + visitor.signals.disliked.size, 0);
const longVisits = visitMinutes.filter((minutes) => minutes >= 2).length;

const railsOf = (row) =>
  [
    { name: 'contract', value: row.pass, ok: row.pass >= LIMITS.contract, kind: 'pct' },
    { name: 'rest-repeat', value: row.exposure, ok: !(row.exposure > LIMITS.exposure), kind: 'pct' },
    { name: 'topic mix', value: row.topicMix, ok: !(row.topicMix < LIMITS.topicMix), kind: 'num' },
    { name: 'maker mix', value: row.makerMix, ok: !(row.makerMix < LIMITS.makerMix), kind: 'num' },
    // 0.0% regret on a log that contains no rejections at all is an empty rail,
    // not a clean one.
    { name: 'regret', value: rejectionSignals ? row.regret : NaN, ok: !(row.regret > LIMITS.regret), kind: 'pct' }
  ].map((rail) => ({ ...rail, ok: Number.isFinite(rail.value) ? rail.ok : null }));

const cell = (text) => ('  ' + text).padStart(RAIL_COL);
const renderRail = (rail) =>
  rail.kind === 'pct' ? pct(rail.value) : Number.isFinite(rail.value) ? rail.value.toFixed(2) : '—';

const baseRails = railsOf(base);
console.log(
  `\n  SPEC §6 guardrails on the pages this blend would have served — narrowed views excluded, ` +
    `${base.varietyPages} pages of at least ${VARIETY_FLOOR} cards and ${base.unscopedSlots} slots judged:`
);
console.log(
  `  limits: contract 100% · rest-repeat ≤${100 * LIMITS.exposure}% · topic mix ≥${LIMITS.topicMix} · ` +
    `maker mix ≥${LIMITS.makerMix} · regret ≤${100 * LIMITS.regret}%`
);
console.log(
  '  topic mix is entropy measured against the page length (1 = every slot a different topic, 0.7 ≈ eight); ' +
    'maker mix is the share of the page from distinct makers (0.65 ≈ fifteen of twenty-four).'
);
console.log(
  '  those two limits are cut around the shipped row below, measured on this corpus, so a candidate is judged ' +
    'against what actually ships rather than against a number someone guessed at.'
);
console.log('  ' + '-'.repeat(NAME_COL + 6 + RAIL_COL * 5));
console.log(
  '  ' +
    'config'.padEnd(NAME_COL) +
    'judged'.padStart(6) +
    baseRails.map((rail) => cell(rail.name)).join('') +
    '  verdict'
);
for (const row of rows) {
  const rails = railsOf(row);
  const failed = rails.filter((rail) => rail.ok === false);
  const unknown = rails.filter((rail) => rail.ok === null);
  const measured = rails.length - unknown.length;
  const names = failed.map((rail) => rail.name).join(', ');
  const lifts = Number.isFinite(row.engaged) && Number.isFinite(base.engaged) && row.engaged > base.engaged;
  let verdict;
  if (row === base) {
    verdict = failed.length
      ? `the shipped blend itself fails ${names}`
      : `the shipped blend clears all ${measured} rails this sample can measure`;
  } else if (failed.length >= 2) {
    verdict = lifts ? `DIES — lifts saves while failing ${names}` : `fails ${names}`;
  } else if (failed.length === 1) {
    verdict = `clears ${measured - 1}, fails ${names}`;
  } else {
    verdict = lifts ? `clears all ${measured} and lifts saves` : `clears all ${measured}, does not lift saves`;
  }
  if (unknown.length) verdict += ` (${unknown.length} unmeasurable on this sample)`;
  console.log(
    '  ' +
      row.name.padEnd(NAME_COL) +
      String(row.varietyPages).padStart(6) +
      rails.map((rail) => cell(renderRail(rail))).join('') +
      '  ' +
      verdict
  );
}

// The gate is only as honest as the evidence under it.
if (engagedSignals < 25 || rejectionSignals === 0) {
  console.log(
    `\n  NOT YET A GATE. The replayed sample contains ${engagedSignals} pins the visitors engaged with and ` +
      `${rejectionSignals} they rejected, across ${longVisits} visits of two minutes or more. Contract, ` +
      `rest-repeat, topic mix and maker mix are computed from the page itself, so those verdicts hold on ` +
      `their own; regret is already reported as unmeasurable for want of a single rejection, and SPEC §6 hangs ` +
      `the launch on “lifts saves while failing two guardrails” — the lifts-saves half has nothing real behind ` +
      `it until actual visits are in the log.`
  );
}

if (flag('show')) {
  console.log('\n  per visitor:');
  for (const visitor of chosen) {
    const row = measure(visitor, base.weights);
    console.log(
      `    ${visitor.uid}  ${String(visitor.events).padStart(5)} events · ${row.pages} pages ranked · ` +
        `engaged ${pct(row.engaged)} · regret ${pct(row.regret)} · contract ${pct(row.pass)}` +
        (visitor.signals.calibrateTs ? ' · calibrated mid-visit' : '')
    );
  }
}

console.log('');
