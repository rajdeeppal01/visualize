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

    applyEvent(user, event, event.ts);
  }

  return {
    uid: sorted[0].uid,
    events: sorted.length,
    signals,
    points,
    impressed,
    log: { impressions, reshown, distinct, sessions: sessionsOf(sorted) }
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
    notes: [...notes].sort((a, b) => b[1] - a[1]).slice(0, 3)
  };
});

const base = rows[0];
const delta = (value, baseline) => {
  if (!Number.isFinite(value) || !Number.isFinite(baseline)) return '';
  const shift = 100 * (value - baseline);
  return ` (${shift >= 0 ? '+' : ''}${shift.toFixed(1)}pt)`;
};

console.log('\n  pages judged against what the visitor did next, within seven days:');
console.log('  ' + '-'.repeat(94));
console.log('  config         pages   contract      engaged      regret    engaged ≤6   pre-calib   post-calib');
for (const row of rows) {
  const own = row === base;
  console.log(
    '  ' +
      row.name.padEnd(13) +
      String(row.pages).padStart(5) +
      ('  ' + pct(row.pass) + (own ? '' : delta(row.pass, base.pass))).padStart(15) +
      ('  ' + pct(row.engaged) + (own ? '' : delta(row.engaged, base.engaged))).padStart(14) +
      ('  ' + pct(row.regret) + (own ? '' : delta(row.regret, base.regret))).padStart(13) +
      ('  ' + pct(row.top6)).padStart(14) +
      ('  ' + pct(row.pre)).padStart(12) +
      ('  ' + pct(row.post)).padStart(13)
  );
  if (row.weights) console.log('    → ' + Object.entries(row.weights).map(([key, value]) => `${key}=${value}`).join(', '));
  if (row.notes.length) console.log('    contract notes: ' + row.notes.map(([note, count]) => `${note} ×${count}`).join(' | '));
}

// The gate is only as honest as the evidence under it. A page can be judged
// against a visitor's future only if that visitor had a future worth judging.
const engagedSignals = chosen.reduce((sum, visitor) => sum + visitor.signals.liked.size, 0);
const hiddenSignals = chosen.reduce((sum, visitor) => sum + visitor.signals.disliked.size, 0);
const longVisits = visitMinutes.filter((minutes) => minutes >= 2).length;
if (engagedSignals < 25 || hiddenSignals === 0) {
  console.log(
    `\n  NOT YET A GATE. The replayed sample contains ${engagedSignals} pins the visitors engaged with and ` +
      `${hiddenSignals} they rejected, across ${longVisits} visits of two minutes or more. The contract column is ` +
      `trustworthy because it is computed from the page itself; the engaged, regret and calibration columns are ` +
      `reading automated traffic, so no ranking change should ship or die on them until real visits are in the log.`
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
