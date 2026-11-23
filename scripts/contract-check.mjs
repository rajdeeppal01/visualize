// Deterministic ranking contract, asserted against a running app.
//
//   npm run contract                             # against npm run dev
//   node scripts/contract-check.mjs              # same thing
//   node scripts/contract-check.mjs --base https://…   # against a hosted app
//
// Time-based rules (hide expiry, taste decay, seen resting) are tested by
// writing visitor records straight into the local file store with back-dated
// timestamps, so nothing has to wait for a clock. Hosted runs keep state in
// Vercel Blob, so there the seed-only checks report SKIP.
import fs from 'node:fs';
import path from 'node:path';

const arg = (name, fallback) => {
  const index = process.argv.indexOf('--' + name);
  const value = process.argv[index + 1];
  return index > -1 && value && !value.startsWith('--') ? value : fallback;
};

const BASE = arg('base', 'http://localhost:3010');
// Only a local run can seed the file store; a hosted app keeps state in Blob.
const LOCAL = /localhost|127\.0\.0\.1/.test(BASE);
const USERS_FILE = path.join(process.cwd(), 'data', 'users.json');
const PINS_FILE = path.join(process.cwd(), 'data', 'pins.json');

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;

const results = [];
const seeded = [];

const check = async (name, fn, needsSeed = false) => {
  if (needsSeed && !LOCAL) {
    results.push('SKIP ' + name + ' — needs the local file store');
    return;
  }
  try {
    await fn();
    results.push('PASS ' + name);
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

function readUsers() {
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  } catch {
    return {};
  }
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
  const users = readUsers();
  users[uid] = { ...blankUser(uid), ...patch };
  fs.writeFileSync(USERS_FILE, JSON.stringify(users));
  seeded.push(uid);
  return uid;
}

async function feed(uid, params = {}) {
  const search = new URLSearchParams({ uid, limit: '24', ...params });
  const response = await fetch(BASE + '/api/feed?' + search.toString(), { cache: 'no-store' });
  assert(response.ok, 'feed HTTP ' + response.status);
  const data = await response.json();
  assert(data.items, 'feed returned no items');
  return data;
}

const ids = (page) => page.items.map((item) => item.pin.id);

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
    assert(list.meta.contract.maxPerCreator <= 2, 'the creator cap broke in following mode');
  });

  await seedCheck('a second page does not repeat the first', async () => {
    const uid = await seed();
    const first = ids(await feed(uid));
    const second = ids(await feed(uid, { cursor: String(first.length), exclude: first.join(',') }));
    const overlap = first.filter((id) => second.includes(id));
    assert(overlap.length === 0, overlap.length + ' pins repeated on the second page');
  });
}

await main();

if (LOCAL) {
  const users = readUsers();
  for (const uid of seeded) delete users[uid];
  fs.writeFileSync(USERS_FILE, JSON.stringify(users));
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
