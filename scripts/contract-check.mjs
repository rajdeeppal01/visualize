// Deterministic ranking contract, asserted against a running app.
//
//   npm run contract                             # against npm run dev
//   node scripts/contract-check.mjs              # same thing
//   node scripts/contract-check.mjs --base https://…   # against a hosted app
//   node scripts/contract-check.mjs --fuzz 60    # plus 60 random visitors
//   … --fuzz 60 --fuzz-seed 42                    # replay that exact round
//
// Time-based rules (hide expiry, taste decay, seen resting) are tested by
// writing visitor records straight into the local file store with back-dated
// timestamps, so nothing has to wait for a clock. Hosted apps use remote
// storage, so there the seed-only checks report SKIP.
import fs from 'node:fs';
import path from 'node:path';

const arg = (name, fallback) => {
  const index = process.argv.indexOf('--' + name);
  const value = process.argv[index + 1];
  return index > -1 && value && !value.startsWith('--') ? value : fallback;
};

const BASE = arg('base', 'http://localhost:3010');
// Only a local run can seed the file store; a hosted app uses remote storage.
const LOCAL = /localhost|127\.0\.0\.1/.test(BASE);
const USERS_FILE = path.join(process.cwd(), 'data', 'users.json');
const PINS_FILE = path.join(process.cwd(), 'data', 'pins.json');
const CALIBRATION_FILE = path.join(process.cwd(), 'data', 'calibration.json');
const FUZZ = Math.max(0, Number.parseInt(arg('fuzz', '0'), 10) || 0);
// One fixed seed per run so a red fuzz is reproducible: --fuzz-seed to move on.
const FUZZ_SEED = Number.parseInt(arg('fuzz-seed', '20261123'), 10) || 1;

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const SESSION_WINDOW = 2 * HOUR;

const results = [];
const seeded = [];

const check = async (name, fn, needsSeed = false) => {
  if (needsSeed && !LOCAL) {
    results.push('SKIP ' + name + ' — needs the local file store');
    return;
  }
  try {
    // A check may return a sentence of its own measurements, so a health number
    // is reported on the run that passed, not only on the one that failed.
    // A check that cannot run for an environmental reason (a rate limit, say)
    // returns { skip } instead of passing vacuously or failing unfairly.
    const note = await fn();
    if (note && typeof note === 'object' && note.skip) {
      results.push('SKIP ' + name + ' — ' + note.skip);
      return;
    }
    results.push('PASS ' + name + (typeof note === 'string' ? ' — ' + note : ''));
  } catch (error) {
    results.push('FAIL ' + name + ' — ' + String(error).slice(0, 220));
  }
};

// A check that needs a seeded visitor only runs against the local file store.
const seedCheck = (name, fn) => check(name, fn, true);

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

function blankUser(uid) {
  const ts = Date.now();
  return {
    uid,
    createdAt: ts,
    updatedAt: ts,
    sessionId: 'contract',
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

function readUsersText() {
  try {
    return fs.readFileSync(USERS_FILE, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

function parseUsers(text) {
  if (text === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    // A file we cannot parse is not a file with no visitors in it.
    throw new Error('data/users.json is not readable JSON — refusing to write it');
  }
}

const USERS_LOCK = path.join(process.cwd(), 'data', 'users.lock');
const LOCK_WAIT = 4000;
const LOCK_STALE = 5000;
const RENAME_TRIES = 8;

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const busy = (error) => ['EPERM', 'EACCES', 'EBUSY'].includes(error?.code);

// The same lock the app store takes: one file holds every visitor, so seeding
// waits for a live write instead of committing over it.
function withUsersLock(task) {
  const started = Date.now();
  for (let attempt = 1; ; attempt++) {
    try {
      fs.writeFileSync(USERS_LOCK, String(process.pid), { flag: 'wx' });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST' && !busy(error)) throw error;
      const held = fs.statSync(USERS_LOCK, { throwIfNoEntry: false });
      if (held && Date.now() - held.mtimeMs > LOCK_STALE) {
        fs.rmSync(USERS_LOCK, { force: true });
        continue;
      }
      if (Date.now() - started > LOCK_WAIT) throw new Error('the local user store stayed locked');
      sleep(attempt * 8 + Math.random() * 12);
    }
  }
  try {
    return task();
  } finally {
    fs.rmSync(USERS_LOCK, { force: true });
  }
}

function commitUsers(users) {
  const temp = USERS_FILE + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(users));
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(temp, USERS_FILE);
      return;
    } catch (error) {
      if (!busy(error) || attempt >= RENAME_TRIES) {
        fs.rmSync(temp, { force: true });
        throw error;
      }
      sleep(attempt * 8 + Math.random() * 12);
    }
  }
}

function mergeUsers(edit) {
  withUsersLock(() => {
    const users = parseUsers(readUsersText());
    edit(users);
    commitUsers(users);
  });
}

let corpus;

// The feed payload deliberately omits image.family, so family rules can only be
// asserted from the seeded corpus.
function familyOf(pinId) {
  return readCorpus()?.get(pinId)?.image?.family ?? null;
}

function readCorpus() {
  if (corpus === undefined) {
    try {
      corpus = new Map(JSON.parse(fs.readFileSync(PINS_FILE, 'utf8')).pins.map((pin) => [pin.id, pin]));
    } catch {
      corpus = null;
    }
  }
  return corpus;
}

const sameFamily = (a, b) => {
  const family = familyOf(a);
  return Boolean(family) && familyOf(b) === family;
};

async function seed(patch = {}) {
  const uid = 'contract_' + Math.random().toString(36).slice(2, 10);
  await mergeUsers((users) => {
    users[uid] = { ...blankUser(uid), ...patch };
  });
  seeded.push(uid);
  return uid;
}

// Every feed response carries the route's own clock, so the latency budget is
// measured from all of them rather than from a round trip that includes this
// script waiting for the network.
const timings = [];

async function feed(uid, params = {}) {
  const search = new URLSearchParams({ uid, limit: '24', ...params });
  const response = await fetch(BASE + '/api/feed?' + search.toString(), { cache: 'no-store' });
  assert(response.ok, 'feed HTTP ' + response.status);
  const reported = /dur=([\d.]+)/.exec(response.headers.get('server-timing') ?? '');
  if (reported) timings.push(Number.parseFloat(reported[1]));
  const data = await response.json();
  assert(data.items, 'feed returned no items');
  return data;
}

const percentile = (values, fraction) => {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(fraction * (sorted.length - 1)))];
};

const ids = (page) => page.items.map((item) => item.pin.id);

// Random visitor profiles against the same invariants, so the rules are
// exercised on inputs the curated checks never think to try.
function rngFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function fuzzRound() {
  if (!LOCAL) {
    results.push('SKIP fuzz — needs the local file store to seed visitors');
    return;
  }
  const library = readCorpus();
  if (!library) {
    results.push('SKIP fuzz — needs the seeded corpus on disk');
    return;
  }
  const rng = rngFrom(FUZZ_SEED);
  const pins = [...library.values()];
  const pinIds = pins.map((pin) => pin.id);
  const creatorIds = [...new Set(pins.map((pin) => pin.creatorId))];
  const topics = [...new Set(pins.map((pin) => pin.topic))];
  const families = [...new Set(pins.map((pin) => pin.image.family).filter(Boolean))];
  let calibrationIds = [];
  try {
    calibrationIds = JSON.parse(fs.readFileSync(CALIBRATION_FILE, 'utf8')).pinIds ?? [];
  } catch {
    calibrationIds = pinIds.slice(0, 18);
  }

  const between = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  const chance = (p) => rng() < p;
  const take = (pool, n) => {
    const deck = [...pool];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck.slice(0, n);
  };

  const failures = [];
  let requests = 0;
  const report = (context, problem) => {
    failures.push({ ...context, problem });
  };

  for (let index = 0; index < FUZZ; index++) {
    const now = Date.now();
    const patch = {
      follows: take(creatorIds, between(0, 8)),
      calibration: take(calibrationIds, between(0, 5)),
      calibrationSkipped: chance(0.2),
      saves: take(pinIds, between(0, 12)).map((pinId) => ({ pinId, ts: now - between(0, 90) * DAY })),
      dwell: take(pinIds, between(0, 10)).map((pinId) => ({ pinId, ms: between(200, 9000), ts: now - between(0, 120) * DAY })),
      hiddenPins: take(pinIds, between(0, 6)),
      hiddenCreators: take(creatorIds, between(0, 2)),
      hiddenTopics: take(topics, between(0, 2)),
      hiddenFamilies: take(families, between(0, 3)),
      seen: Object.fromEntries(take(pinIds, between(0, 20)).map((id) => [id, now - between(0, 72) * HOUR])),
      feedback: take(pinIds, between(0, 4)).map((pinId) => ({ pinId, action: chance(0.5) ? 'less' : 'more', ts: now - between(0, 30) * DAY }))
    };
    // Every hide in the fuzz pool is live; expiry has its own curated check.
    patch.hiddenAt = {};
    for (const id of patch.hiddenPins) patch.hiddenAt['pin:' + id] = now - between(0, 20) * DAY;
    for (const id of patch.hiddenCreators) patch.hiddenAt['creator:' + id] = now - between(0, 20) * DAY;
    for (const id of patch.hiddenTopics) patch.hiddenAt['topic:' + id] = now - between(0, 20) * DAY;
    for (const id of patch.hiddenFamilies) patch.hiddenAt['family:' + id] = now - between(0, 20) * DAY;
    const recentSeen = Object.entries(patch.seen)
      .filter(([, ts]) => now - ts < SESSION_WINDOW)
      .map(([id]) => id);

    const params = { limit: String(between(4, 48)) };
    for (const key of ['interest', 'following', 'fresh', 'surprise', 'diversity']) {
      if (chance(0.5)) params[key] = String(between(0, 200) / 100);
    }
    if (chance(0.25)) params.includeSeen = 'true';
    if (chance(0.2)) params.mode = 'following';
    if (chance(0.3)) {
      if (chance(0.5)) params.topic = topics[between(0, topics.length - 1)];
      else params.q = ['ceramic', 'light', 'night', 'street', 'water', 'quiet', 'portrait', 'desert'][between(0, 7)];
    }
    if (chance(0.2)) params.exclude = take(pinIds, between(1, 40)).join(',');
    const scoped = Boolean(params.topic || params.q || params.mode);

    const uid = await seed(patch);
    const context = { uid, params, hiddenPins: patch.hiddenPins.length, follows: patch.follows.length };
    const get = async (extra = {}) => {
      const search = new URLSearchParams({ uid, ...params, ...extra });
      const response = await fetch(BASE + '/api/feed?' + search.toString(), { cache: 'no-store' });
      requests++;
      if (!response.ok) throw new Error('feed HTTP ' + response.status);
      return response.json();
    };

    let page;
    try {
      page = await get();
    } catch (error) {
      report(context, 'the feed refused a legal request: ' + String(error));
      continue;
    }

    const list = ids(page);
    const contract = page.meta.contract;
    if (new Set(list).size !== list.length) report(context, 'a pin repeated on one page');
    if (contract.duplicatesOnPage !== 0) report(context, contract.duplicatesOnPage + ' near-duplicates on the page');
    // The caps are discovery-page rules. On a view the visitor narrowed on
    // purpose, all the concentration in the world is the thing they asked for.
    if (!scoped && contract.maxPerCreator > 2) report(context, 'creator cap broke at ' + contract.maxPerCreator);
    if (!scoped) {
      const limit = Number(params.limit);
      const counts = new Map();
      for (const item of page.items) counts.set(item.pin.topic, (counts.get(item.pin.topic) ?? 0) + 1);
      const busiest = Math.max(0, ...counts.values());
      const ceiling = Math.max(1, Math.floor(limit * 0.3));
      if (busiest > ceiling) {
        report(context, `topic cap broke: ${busiest} of ${page.items.length} slots in one topic, ceiling ${ceiling}`);
      }
    }
    if (!contract.pass) report(context, 'contract failed: ' + contract.notes.join(' | '));
    if (Boolean(contract.scoped) !== scoped) report(context, 'scoped flag said ' + contract.scoped + ' for ' + JSON.stringify(params));
    if (page.items.some((item) => item.reason.code !== item.source || !item.reason.label)) {
      report(context, 'a reason did not match the source that won the slot');
    }
    const leakedPin = list.filter(
      (id) =>
        patch.hiddenPins.includes(id) ||
        patch.hiddenTopics.includes(page.items.find((item) => item.pin.id === id)?.pin.topic) ||
        patch.hiddenCreators.includes(page.items.find((item) => item.pin.id === id)?.creator.id) ||
        patch.hiddenFamilies.includes(familyOf(id))
    );
    if (leakedPin.length) report(context, 'a hidden pin, maker, topic or family leaked: ' + leakedPin[0]);
    if (params.mode === 'following') {
      const stranger = page.items.find((item) => !patch.follows.includes(item.creator.id));
      if (stranger) report(context, 'following mode showed unfollowed maker ' + stranger.creator.name);
    }
    if (params.topic) {
      const stranger = page.items.find((item) => item.pin.topic !== params.topic);
      if (stranger) report(context, 'the topic filter leaked ' + stranger.pin.topic);
    }
    if (!params.includeSeen && !scoped && params.mode !== 'following') {
      const reshown = recentSeen.filter((id) => list.includes(id));
      if (reshown.length) report(context, 'a pin seen this session was reshown: ' + reshown[0]);
    }
    if (ids(await get()).join() !== list.join()) report(context, 'the same visitor and params gave two different pages');

    if (page.meta.nextCursor) {
      if (Number(page.meta.nextCursor) <= Number(page.meta.cursor ?? 0)) {
        report(context, 'cursor did not advance to ' + page.meta.nextCursor);
      }
      const next = await get({ cursor: String(page.meta.nextCursor), exclude: list.join(',') });
      const overlap = list.filter((id) => ids(next).includes(id));
      if (overlap.length) report(context, overlap.length + ' pins repeated on the next page');
      if (next.items.some((item) => item.source === undefined)) report(context, 'a second-page item arrived without a source');
    }
  }

  if (failures.length) {
    results.push('FAIL fuzz — ' + failures.length + ' violations in ' + requests + ' requests (seed ' + FUZZ_SEED + ')');
    console.log('\nfuzz violations (seed ' + FUZZ_SEED + '):');
    for (const failure of failures.slice(0, 5)) console.log('  ' + JSON.stringify(failure));
    console.log('replay one with: node scripts/contract-check.mjs --fuzz 1 --fuzz-seed <n>\n');
    return;
  }
  results.push('PASS fuzz — ' + FUZZ + ' random visitors, ' + requests + ' requests, no violations (seed ' + FUZZ_SEED + ')');
}

async function main() {
  // An unknown visitor ranks with an empty profile — the same page every time.
  const anon = 'contract_anon_' + Date.now();
  const page = await feed(anon);
  const wide = await feed(anon, { limit: '48' });
  const contract = page.meta.contract;

  assert(page.items.length >= 20, 'expected a full first page, got ' + page.items.length);

  await check('the first page passes its own contract', async () => {
    assert(contract.pass, 'contract failed: ' + contract.notes.join(' | '));
    assert(!contract.scoped, 'an unfiltered page should not read as scoped');
  });

  await seedCheck('a page is deterministic for the same visitor', async () => {
    const uid = await seed();
    assert(ids(await feed(uid)).join() === ids(await feed(uid)).join(), 'two identical requests disagreed');
  });

  await seedCheck('ranking depends on taste, not on who is asking', async () => {
    const one = await seed();
    const two = await seed();
    assert(ids(await feed(one)).join() === ids(await feed(two)).join(), 'two empty profiles diverged');
    assert(ids(await feed(one)).join() === ids(page).join(), 'an empty profile did not match the anonymous page');
  });

  await check('no pin repeats and no near-duplicate shares a page', async () => {
    const list = ids(page);
    assert(new Set(list).size === list.length, 'duplicate pin ids on one page');
    assert(contract.duplicatesOnPage === 0, contract.duplicatesOnPage + ' near-duplicates');
    const wideList = ids(wide);
    assert(new Set(wideList).size === wideList.length, 'duplicate pin ids on a wide page');
  });

  await check('one maker takes at most two slots', async () => {
    assert(contract.maxPerCreator <= 2, 'maxPerCreator ' + contract.maxPerCreator);
    assert(wide.meta.contract.maxPerCreator <= 2, 'wide maxPerCreator ' + wide.meta.contract.maxPerCreator);
  });

  await check('one topic takes at most thirty percent of a page', async () => {
    assert(contract.maxTopicPct <= 0.31, 'maxTopicPct ' + contract.maxTopicPct);
  });

  await check('fresh and exploration floors are actually met', async () => {
    // A ceil() of a 24-slot page, so three fresh pins and two wildcards.
    assert(contract.freshPct >= 0.1 - 1e-9, 'fresh floor missed: ' + contract.freshPct.toFixed(4));
    assert(contract.explorationPct >= 0.08 - 1e-9, 'exploration floor missed: ' + contract.explorationPct.toFixed(4));
    assert(wide.meta.contract.freshPct >= 0.1 - 1e-9, 'the wide page lost its fresh band');
    // A band nobody can fill is allowed, but only out loud. Silence is how a
    // dead freshness rule survived a whole release.
    const waived = (stats) => stats.notes.filter((note) => note.includes('waived'));
    assert(
      contract.freshPct > 0 || waived(contract).length > 0,
      'an empty fresh band passed the contract without saying so'
    );
  });

  await check('every pin ships with the reason it was chosen', async () => {
    assert(page.items.every((item) => item.reason.code && item.reason.label), 'a pin shipped without a reason');
    assert(
      page.items.every((item) => item.reason.code === item.source),
      'a reason did not name the source that won the slot'
    );
    assert(contract.semanticPct >= 0.6 - 1e-9, 'only ' + Math.round(contract.semanticPct * 100) + '% taste-based reasons');
  });

  await check(
    'a hidden pin and its visual family stay out',
    async () => {
      const victim = page.items[3];
      const family = familyOf(victim.pin.id);
      const uid = await seed({
        hiddenPins: [victim.pin.id],
        hiddenFamilies: family ? [family] : [],
        hiddenAt: {
          ['pin:' + victim.pin.id]: Date.now(),
          ...(family ? { ['family:' + family]: Date.now() } : {})
        }
      });
      const list = ids(await feed(uid, { limit: '48' }));
      assert(!list.includes(victim.pin.id), 'the hidden pin came back');
      const siblings = ids(wide).filter((id) => id !== victim.pin.id && sameFamily(id, victim.pin.id));
      assert(
        list.every((id) => !siblings.includes(id)),
        'a pin from the hidden visual family came back'
      );
    },
    true
  );

  await seedCheck('hiding a creator removes all their pins', async () => {
    const victim = page.items[0];
    const uid = await seed({
      hiddenCreators: [victim.creator.id],
      hiddenAt: { ['creator:' + victim.creator.id]: Date.now() }
    });
    const list = ids(await feed(uid, { limit: '48' }));
    assert(
      !wide.items.filter((item) => item.creator.id === victim.creator.id).some((item) => list.includes(item.pin.id)),
      'a creator survived the hide'
    );
  });

  await seedCheck('hiding a topic removes that topic', async () => {
    const victim = page.items.find((item) => item.pin.topic);
    const uid = await seed({
      hiddenTopics: [victim.pin.topic],
      hiddenAt: { ['topic:' + victim.pin.topic]: Date.now() }
    });
    const list = await feed(uid, { limit: '48' });
    assert(!list.items.some((item) => item.pin.topic === victim.pin.topic), 'the hidden topic came back');
  });

  await seedCheck('a hide expires after thirty days', async () => {
    const victim = wide.items[6];
    assert(victim.pin.id, 'no victim pin in the wide page');
    const active = await seed({
      hiddenPins: [victim.pin.id],
      hiddenAt: { ['pin:' + victim.pin.id]: Date.now() - DAY }
    });
    const expired = await seed({
      hiddenPins: [victim.pin.id],
      hiddenAt: { ['pin:' + victim.pin.id]: Date.now() - 31 * DAY }
    });
    assert(!ids(await feed(active, { limit: '48' })).includes(victim.pin.id), 'sanity: a live hide must hold');
    assert(
      ids(await feed(expired, { limit: '48' })).includes(victim.pin.id),
      'a thirty-one day old hide still suppresses the pin'
    );
  });

  await seedCheck('seen pins rest for the session unless asked back', async () => {
    const victim = wide.items[2];
    const uid = await seed({ seen: { [victim.pin.id]: Date.now() - 5 * MINUTE } });
    assert(!ids(await feed(uid, { limit: '48' })).includes(victim.pin.id), 'a just-seen pin was reshown');
    assert(
      ids(await feed(uid, { limit: '48', includeSeen: 'true' })).includes(victim.pin.id),
      'includeSeen did not bring it back'
    );
  });

  await seedCheck('taste weight decays with a twenty-one day half-life', async () => {
    // Two dwell signals of equal strength with only their ages swapped, and no
    // saves or calibration in the first pair. Saves decay too, but a save also
    // picks the visual seed, so dwell is the signal that isolates the clock.
    const library = readCorpus();
    assert(library, 'the decay check needs the seeded corpus on disk');
    const cosine = (a, b) => {
      let dot = 0;
      let left = 0;
      let right = 0;
      for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        left += a[i] * a[i];
        right += b[i] * b[i];
      }
      return dot / Math.sqrt(left * right || 1);
    };
    const embeddingOf = (pinId) => library.get(pinId).image.embedding;

    const first = wide.items[0];
    const other = wide.items
      .filter((item) => item.pin.topic && item.pin.topic !== first.pin.topic)
      .map((item) => ({ item, away: cosine(embeddingOf(first.pin.id), embeddingOf(item.pin.id)) }))
      .sort((a, b) => a.away - b.away)[0].item;
    assert(other.pin.id !== first.pin.id, 'no visually distant partner pin to test decay with');

    const recent = Date.now();
    const ancient = recent - 84 * DAY;
    const dwell = (recentOne, oldOne) => [
      { pinId: first.pin.id, ms: 4000, ts: recentOne },
      { pinId: other.pin.id, ms: 4000, ts: oldOne }
    ];
    // The band of pins that read as closer to one signal than the other. How
    // many of the 48 slots that band takes is the observable the clock moves.
    const leanSet = (anchor, rival) => {
      const anchorVector = embeddingOf(anchor);
      const rivalVector = embeddingOf(rival);
      return new Set(
        [...library.values()]
          .filter(
            (pin) =>
              cosine(embeddingOf(pin.id), anchorVector) - cosine(embeddingOf(pin.id), rivalVector) > 0.05
          )
          .map((pin) => pin.id)
      );
    };
    const leanCount = (data, set) => data.items.filter((item) => set.has(item.pin.id)).length;
    // A band can be entirely absent from a page — that is the strongest possible
    // result here — so the score comparison only speaks when both pages carry it.
    const leanMean = (data, set) => {
      const on = data.items.filter((item) => set.has(item.pin.id));
      return on.length < 5 ? null : on.reduce((sum, item) => sum + item.score, 0) / on.length;
    };

    const leansFirst = await seed({ dwell: dwell(recent, ancient) });
    const leansOther = await seed({ dwell: dwell(ancient, recent) });
    const pageA = await feed(leansFirst, { limit: '48' });
    const pageB = await feed(leansOther, { limit: '48' });

    const firstLean = leanSet(first.pin.id, other.pin.id);
    const otherLean = leanSet(other.pin.id, first.pin.id);
    assert(
      leanCount(pageA, firstLean) > leanCount(pageB, firstLean),
      `swapping the ages did not move the band: ${leanCount(pageA, firstLean)} slots vs ${leanCount(pageB, firstLean)}`
    );
    assert(
      leanCount(pageB, otherLean) > leanCount(pageA, otherLean),
      `the decayed signal still held its slots: ${leanCount(pageB, otherLean)} vs ${leanCount(pageA, otherLean)}`
    );
    const meanA = leanMean(pageA, firstLean);
    const meanB = leanMean(pageB, firstLean);
    if (meanA !== null && meanB !== null) {
      assert(meanA > meanB, 'the recent signal left no mark on the scores its look-alikes carry');
    }
    assert(ids(pageA).join() !== ids(pageB).join(), 'the same signals at different ages produced the same page');

    // Eight half-lives should leave almost nothing of a signal, so a sixteen
    // week old dwell must not move the page at all, while the same signal from
    // today has to move it.
    const calibrated = [other.pin.id];
    const ancientDwell = [{ pinId: first.pin.id, ms: 4000, ts: Date.now() - 168 * DAY }];
    const recentDwell = [{ pinId: first.pin.id, ms: 4000, ts: Date.now() }];
    const drowned = await feed(await seed({ calibration: calibrated, dwell: ancientDwell }), { limit: '48' });
    const alive = await feed(await seed({ calibration: calibrated, dwell: recentDwell }), { limit: '48' });
    const alone = await feed(await seed({ calibration: calibrated }), { limit: '48' });
    assert(
      leanCount(alone, firstLean) <= leanCount(alone, otherLean) + 4,
      'sanity: the calibration baseline should not lean to the dwell pin'
    );
    assert(
      leanCount(alive, firstLean) > leanCount(drowned, firstLean) + 5,
      `a day-old dwell moved ${leanCount(alive, firstLean)} slots against ${leanCount(drowned, firstLean)} for a sixteen-week one`
    );
    assert(
      Math.abs(leanCount(drowned, firstLean) - leanCount(alone, firstLean)) <= 5,
      `a sixteen-week-old dwell moved the page ${leanCount(drowned, firstLean) - leanCount(alone, firstLean)} slots`
    );
  });

  await seedCheck('a calibrated taste reorders the feed', async () => {
    const pin = page.items[8].pin;
    const uid = await seed({ calibration: [pin.id, pin.id], saves: [{ pinId: pin.id, ts: Date.now() }] });
    const list = ids(await feed(uid, { limit: '48' }));
    assert(list.join() !== ids(wide).join(), 'a strong taste signal did not change the page');
    assert(list[0] !== undefined, 'the calibrated feed came back empty');
  });

  await seedCheck('search scopes the page without breaking the contract', async () => {
    const token = (page.items[0].pin.styleTags[0] || 'light').split(' ')[0];
    const searched = await feed(await seed(), { q: token });
    assert(searched.meta.contract.scoped, 'a search page should read as scoped');
    assert(searched.items.length > 0, `search for “${token}” found nothing`);
    assert(
      searched.items.every((item) =>
        [item.pin.title, item.pin.description, item.pin.topic, item.creator.name, ...(item.pin.styleTags ?? [])]
          .join(' ')
          .toLowerCase()
          .includes(token.toLowerCase())
      ),
      `a pin on the “${token}” page did not match the token`
    );
  });

  await seedCheck('a topic chip returns only that topic', async () => {
    const topic = page.items[1].pin.topic;
    const scoped = await feed(await seed(), { topic });
    assert(scoped.items.length > 0, 'the topic page came back empty');
    assert(scoped.items.every((item) => item.pin.topic === topic), 'the topic filter leaked');
    assert(scoped.meta.contract.scoped, 'a topic page should read as scoped');
  });

  await seedCheck('following mode only shows makers you follow', async () => {
    const creators = [...new Set(page.items.map((item) => item.creator.id))].slice(0, 4);
    const uid = await seed({ follows: creators });
    const list = await feed(uid, { mode: 'following', limit: '48' });
    assert(list.items.length > 0, 'the following feed came back empty');
    assert(list.items.every((item) => creators.includes(item.creator.id)), 'an unfollowed creator leaked in');
    assert(list.meta.contract.pass, 'the following tab failed its own contract: ' + list.meta.contract.notes.join(' | '));
    // The Following tab is a view the visitor narrowed on purpose, so the
    // discovery caps lift there instead of truncating the page to eight cards.
    assert(
      list.items.length > creators.length * 2,
      `the following tab still capped at two per maker (${list.items.length} cards from ${creators.length} makers)`
    );
  });

  await seedCheck('a following floor the caps cannot fill is waived out loud', async () => {
    // Three makers at two pins each is six slots; a 48-card page asks for eight.
    const creators = [...new Set(wide.items.map((item) => item.creator.id))].slice(0, 3);
    const uid = await seed({ follows: creators });
    const stats = (await feed(uid, { limit: '48' })).meta.contract;
    assert(
      stats.followPct < 0.15,
      `the ceiling moved, so this check is testing nothing (${Math.round(stats.followPct * 100)}% following)`
    );
    assert(stats.pass, 'an unfillable following floor failed the contract: ' + stats.notes.join(' | '));
    assert(
      stats.notes.some((note) => note.includes('Following floor waived')),
      'an unfillable following floor passed without saying so: ' + stats.notes.join(' | ')
    );
  });

  await seedCheck('a narrowed view fills the page instead of truncating it', async () => {
    const corpus = readCorpus();
    assert(corpus, 'this check reads data/pins.json to find the topic the caps starve most');
    const byTopic = new Map();
    for (const pin of corpus.values()) {
      const bucket = byTopic.get(pin.topic) ?? [];
      bucket.push(pin);
      byTopic.set(pin.topic, bucket);
    }
    // A topic with plenty of pins but few makers is where a two-per-creator cap
    // turns a 24-card request into a four-card stub.
    let topic = null;
    let ceiling = 0;
    for (const [name, pins] of byTopic) {
      if (pins.length < 24) continue;
      const perMaker = new Map();
      for (const pin of pins) perMaker.set(pin.creatorId, (perMaker.get(pin.creatorId) ?? 0) + 1);
      const capped = [...perMaker.values()].reduce((sum, count) => sum + Math.min(count, 2), 0);
      if (topic === null || capped < ceiling) {
        topic = name;
        ceiling = capped;
      }
    }
    assert(topic, 'no single topic in the corpus can fill a page');
    const uid = await seed();
    const scoped = await feed(uid, { topic, limit: '24' });
    assert(scoped.items.length >= 20, `the “${topic}” page held only ${scoped.items.length} cards`);
    if (ceiling < 20) {
      assert(
        scoped.items.length > ceiling,
        `the creator cap still applied inside “${topic}”: the page stopped at its ceiling of ${ceiling}`
      );
    }
    assert(scoped.items.every((item) => item.pin.topic === topic), 'the topic page leaked another topic');
    assert(scoped.meta.contract.scoped, 'a topic page should read as scoped');
    assert(scoped.meta.contract.duplicatesOnPage === 0, 'the topic page repeated a visual family');
    assert(scoped.meta.contract.pass, 'the topic page failed: ' + scoped.meta.contract.notes.join(' | '));
    const searched = await feed(uid, { q: 'light', limit: '24' });
    assert(searched.items.length >= 20, `a search page held only ${searched.items.length} of 24 cards`);
    assert(searched.meta.contract.pass, 'the search page failed its contract');
  });

  await seedCheck('a second page does not repeat the first', async () => {
    const uid = await seed();
    const first = ids(await feed(uid));
    const second = ids(await feed(uid, { cursor: String(first.length), exclude: first.join(',') }));
    const overlap = first.filter((id) => second.includes(id));
    assert(
      overlap.length === 0,
      overlap.length + ' pins repeated on the second page'
    );
  });

  // The rest window only holds if seen[] survives the write. Two processes
  // touch this file — the dev server and this suite — so each one's write runs
  // while the other is mid-read-modify-write, and neither may lose a record.
  await seedCheck('a second process writing the store cannot erase a visitor', async () => {
    const tag = 'race_' + Math.random().toString(36).slice(2, 8);
    const visitors = Array.from({ length: 6 }, (_, i) => `${tag}_v${i}`);
    const outsider = Array.from({ length: 48 }, (_, i) => `${tag}_x${i}`);
    const pins = Array.from({ length: 10 }, (_, i) => `p-${String(i + 1).padStart(3, '0')}`);
    seeded.push(...visitors, ...outsider);
    const tick = () => new Promise((resolve) => setImmediate(resolve));

    const inflight = [];
    for (let round = 0; round < outsider.length; round++) {
      // Fire a write at the server, then write the same file here, without
      // waiting for the server to finish. That overlap is the whole point.
      for (const uid of visitors) {
        inflight.push(
          fetch(BASE + '/api/event', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ uid, type: 'impression', pinId: pins[round % pins.length], surface: 'feed' })
          })
        );
      }
      mergeUsers((users) => {
        users[outsider[round]] = { ...blankUser(outsider[round]), seen: { 'p-001': Date.now() } };
      });
      await tick();
    }
    const responses = await Promise.all(inflight);
    assert(responses.every((response) => response.ok), 'an impression write was refused by the api');

    const users = parseUsers(readUsersText());
    const lostSeen = visitors.filter((uid) => Object.keys(users[uid]?.seen ?? {}).length !== pins.length);
    assert(lostSeen.length === 0, `${lostSeen.length} of ${visitors.length} visitors lost seen entries`);
    const lostOutsider = outsider.filter((uid) => !users[uid]);
    assert(
      lostOutsider.length === 0,
      `${lostOutsider.length} of ${outsider.length} records written by this process were overwritten`
    );
  });

  // Roadmap item 3: the fuzzer gives each visitor its own turn, so nothing yet
  // proved the app holds up when a whole room of them arrives at once — which is
  // the exact failure that lost 99 seen entries from the live log.
  //
  // Both halves of this check were proved against the failure they claim to
  // catch. Erasing one session's saved pin from the store before the assertions
  // turns it red with "1 of 24 sessions lost their saves", and running the whole
  // suite with the writer lock bypassed in store.ts did worse than fail a check:
  // two processes renaming the same file without excluding each other made
  // Windows degrade the replace into a non-truncating copy, and 66 bytes of an
  // older document stayed glued to the end of a shorter one. The store then
  // refused to be read rather than pretending to be empty — the corrupt-file
  // rule in store.ts is what made that loud instead of silent.
  await check('concurrent sessions keep the contract and their own writes', async () => {
    const SESSIONS = 24;
    const REST = 10;
    const tag = 'swarm_' + Math.random().toString(36).slice(2, 8);
    const visitors = Array.from({ length: SESSIONS }, (_, index) => `${tag}_v${index}`);
    if (LOCAL) seeded.push(...visitors);

    const post = async (route, body) => {
      const res = await fetch(BASE + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) broken.push(`${body.uid} ${route} returned ${res.status}`);
      return res;
    };

    let pages = 0;
    const broken = [];
    const session = async (uid, index) => {
      const sid = `${tag}_s${index}`;
      const judge = (page) => {
        pages++;
        const list = ids(page);
        if (!page.meta.contract.pass) broken.push(`${uid} served a page that failed its own contract`);
        if (new Set(list).size !== list.length) broken.push(`${uid} got the same pin twice on one page`);
        return list;
      };

      const first = judge(await feed(uid, { sid }));
      // A real visitor fires these in a burst, not one at a time.
      await Promise.all(first.slice(0, REST).map((pinId) => post('/api/event', { uid, type: 'impression', pinId, surface: 'feed' })));
      await post('/api/feedback', { uid, action: 'save', pinId: first[1] });
      const second = judge(await feed(uid, { sid }));
      await post('/api/feedback', { uid, action: 'hide', pinId: second[0], scope: 'pin' });
      const third = judge(await feed(uid, { sid }));
      if (third.includes(second[0])) broken.push(`${uid} was served a pin they had just hidden`);
      return { uid, sid, saved: first[1], hidden: second[0], seen: first.slice(0, REST), third };
    };

    try {
      const outcomes = await Promise.all(visitors.map(session));
      assert(broken.length === 0, broken.slice(0, 3).join(' | '));

      const lost = (label, missing) => {
        assert(missing.length === 0, `${missing.length} of ${SESSIONS} sessions lost their ${label}`);
      };

      if (LOCAL) {
        // Every write above went through the lock a live browser holds too, so the
        // question is not whether one visitor was served but whether any record won.
        const users = parseUsers(readUsersText());
        lost('saves', outcomes.filter((o) => !(users[o.uid]?.saves ?? []).some((save) => save.pinId === o.saved)));
        lost('hides', outcomes.filter((o) => !(users[o.uid]?.hiddenPins ?? []).includes(o.hidden)));
        lost(
          'seen entries',
          outcomes.filter((o) => o.seen.some((pinId) => !users[o.uid]?.seen?.[pinId]))
        );
      } else {
        // Against a hosted store, verify persisted saves via /api/me and seen/hide
        // enforcement via the ranked pages already returned.
        const checks = await Promise.all(
          outcomes.map(async (o) => {
            const res = await fetch(`${BASE}/api/me?uid=${encodeURIComponent(o.uid)}`);
            const me = res.ok ? await res.json() : null;
            const savedOk = (me?.savedPinIds ?? []).includes(o.saved);
            const restRepeated = o.seen.filter((pinId) => o.third.includes(pinId));
            return { uid: o.uid, savedOk, restRepeated };
          })
        );
        lost('saves', checks.filter((c) => !c.savedOk));
        lost('seen rest window', checks.filter((c) => c.restRepeated.length > 0));
      }
      return `${SESSIONS} sessions, ${pages} pages, ${outcomes.length * (REST + 2)} writes, no lost records`;
    } finally {
      if (!LOCAL) {
        await Promise.all(
          visitors.map((uid) =>
            fetch(BASE + '/api/reset', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ uid })
            }).catch(() => undefined)
          )
        );
      }
    }
  });

  if (FUZZ) await fuzzRound();

  // The visitor swarm proves the feed path; this proves the account path. Two
  // tabs editing one profile must both land: on Postgres the update is a
  // compare-and-swap that retries from the newer record, on the file store it
  // is the accounts lock. Without either, the second writer commits over a
  // record it never read and one edit silently disappears. The run leaves one
  // tiny throwaway account behind — there is no delete-account API.
  await check('concurrent profile edits both land', async () => {
    const handle = 'cas' + Math.random().toString(36).slice(2, 10);
    const reg = await fetch(BASE + '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ handle, password: 'contract-cas-' + handle, displayName: 'CAS Check' })
    });
    if (reg.status === 429) return { skip: 'sign-up rate limit reached; reruns within the hour skip' };
    assert(reg.status === 201, `register returned ${reg.status}`);
    const cookie = (reg.headers.get('set-cookie') ?? '').split(';')[0];
    assert(cookie, 'register did not set a session cookie');

    const patch = (body) =>
      fetch(BASE + '/api/account', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify(body)
      });

    // Different fields on purpose: a stale-base overwrite then shows up as a
    // missing field, whichever of the two writes lost.
    const [nameRes, bioRes] = await Promise.all([patch({ displayName: 'Editor A' }), patch({ bio: 'written by B' })]);
    assert(nameRes.ok, `displayName edit returned ${nameRes.status}`);
    assert(bioRes.ok, `bio edit returned ${bioRes.status}`);

    const res = await fetch(`${BASE}/api/user/${encodeURIComponent(handle)}`);
    assert(res.ok, `profile read returned ${res.status}`);
    const account = (await res.json()).user;
    assert(account.displayName === 'Editor A', `displayName edit was lost (found "${account.displayName}")`);
    assert(account.bio === 'written by B', `bio edit was lost (found "${account.bio}")`);
    return `@${handle}: both concurrent edits survived`;
  });

  if (!LOCAL) {
    const latencyUid = 'contract_hosted_' + Math.random().toString(36).slice(2, 10);
    for (let page = 0; page < 40; page++) await feed(latencyUid, { limit: '24' });
    await fetch(BASE + '/api/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uid: latencyUid })
    });
  }

  // SPEC §6 makes these numbers a precondition for running an experiment, so
  // they are measured across the whole suite instead of asserted in prose. The
  // route's own clock is what is timed, not this script's round trip.
  await check('server-side feed latency stays inside the 250ms budget', async () => {
    assert(timings.length >= 40, `only ${timings.length} timed feed responses to judge`);
    const median = percentile(timings, 0.5);
    assert(median < 250, `median ${median.toFixed(1)}ms is over the 250ms budget`);
    return (
      `${timings.length} pages ranked, median ${median.toFixed(1)}ms, p75 ${percentile(timings, 0.75).toFixed(1)}ms, ` +
      `p95 ${percentile(timings, 0.95).toFixed(1)}ms, slowest ${Math.max(...timings).toFixed(1)}ms`
    );
  });
}

await main();

if (LOCAL) {
  await mergeUsers((users) => {
    for (const uid of seeded) delete users[uid];
  });
}

const failed = results.filter((line) => line.startsWith('FAIL')).length;
const skipped = results.filter((line) => line.startsWith('SKIP')).length;
console.log(results.join('\n'));
console.log(
  `SUMMARY ${results.length - failed - skipped}/${results.length - skipped} passed` +
    (skipped ? `, ${skipped} skipped` : '') +
    `  (${BASE})`
);
process.exit(failed ? 1 : 0);
