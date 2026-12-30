# Visualize — Feed Contract v1

A visual discovery feed for a Pinterest-class product, defined as a set of invariants a ranking system must uphold, not just a model that predicts clicks. This document is the source of truth for the prototype in this repository and the contract any future ranking service must satisfy.

---

## 1. Principles

1. **The feed is the product.** The masonry grid is a rendering of a ranking decision. Treat layout, latency, and ranking as one system.
2. **Constraints before scores.** Engagement scores decide *order*; invariants decide *what is allowed to appear*. A high-scoring item that violates the contract is dropped, not smoothed over.
3. **Taste is visual and explicit.** Personalization is driven by image-embedding similarity, not only by topic labels or click history. The user's taste vector must be inspectable.
4. **Every item explains itself.** Each pin carries a reason code ("Because you saved *Quiet Corner*"). The grid stays image-first; the reason is shown on demand behind the pin menu, never printed over the art. No unexplained ranking.
5. **Negative signals are first-class.** Hides, fast skips, and seen markers are logged and act as hard filters, not tie-breakers.
6. **Freshness and fairness are quotas, not hopes.** Fresh, exploration, creator, and topic floors are enforced at assembly time.
7. **Prototype fidelity over scale.** The demo runs on one machine with real visual embeddings and a real two-stage ranker; storage and transport are swappable for production infrastructure.

---

## 2. Invariants (the contract)

Evaluated per rendered page of **20 cards** in the prototype (scaled proportionally for other page sizes; the API default is 24). A page is invalid if any invariant fails.

| # | Invariant | Default | Enforcement |
|---|-----------|---------|-------------|
| C1 | No visual duplicates | Two pins never co-occur on a page when they share an `imageFamily`, or when dHash Hamming distance ≤ 6 **and** embedding cosine ≥ 0.98; a pin never repeats within a scroll session, and pagination also excludes duplicates of already-rendered pins | Hard filter during selection |
| C2 | Following floor | ≥ 15% (≥ 3/20) from followed creators, when the user follows ≥ 3 creators and the creator cap leaves room (three makers at two pins each cannot fill an eight-slot floor). Legacy: the v1 interface has no follow action, so this applies only to stored profiles | Quota repair |
| C3 | Freshness floor | ≥ 10% (≥ 2/20) from the fresh band: the newest 72h of the library's own publishing timeline, widened to the newest tenth of the corpus span when the library publishes slower than that (§4.2) | Quota repair |
| C4 | Creator cap | ≤ 2 pins per creator per Discover page; lifted on a scoped view (see below) | Hard cap during selection |
| C5 | Topic cap | ≤ 30% (≤ 6/20) per topic per Discover page; lifted on a scoped view | Hard cap during selection |
| C6 | Exploration floor | ≥ 8% (≥ 2/20) outside the user's top-3 interest clusters | Quota repair |
| C7 | Seen suppression | Discover suppresses pins seen in the last 2h by default; pins seen in the last 24h score ×0.15; `includeSeen=true` lifts suppression. Explicitly scoped views (search, topic, legacy Following mode) may resurface seen pins, still downranked | Score penalty + filter |
| C8 | Negative feedback | Hiding a pin suppresses the pin **and its visual family**; hiding a creator or topic suppresses every matching pin. Suppression lasts 30 days from the action | Hard filter |
| C9 | Reason codes | 100% of items carry a reason code; ≥ 60% of a page carries a semantic reason (save/topic/visual), not just "popular". Reasons are exposed on demand behind the pin menu; the grid stays image-first | Assembly gate |
| C10 | Ad density (future) | ≤ 1 promotional card per 12 cards, clearly labeled, excluded from quotas | Assembly gate |

C1–C8 are non-negotiable. C9 may degrade to fallback reasons only if the page would otherwise be under-filled. C10 applies when ads exist.

These invariants are executable, not aspirational: `npm run contract` (`scripts/contract-check.mjs`) drives a running app and asserts every rule above, seeding back-dated visitor records so the time-based ones — hide expiry, seen resting, the twenty-one day half-life — never have to wait for a clock.

**Measurable page-level outputs** returned by the API: `contract.followPct`, `freshPct`, `maxPerCreator`, `maxTopicPct`, `explorationPct`, `semanticPct`, `duplicatesOnPage`, plus `pass`, `scoped`, and explanatory `notes`. The UI renders a compact "feed notes" strip and a full contract card from this object so the contract is visible, not implied. On a scoped view (`scoped=true` — a search, a topic chip) the visitor narrowed the page on purpose, so both variety caps and every floor lift there; dedupe (C1) and reason coverage (C9) never do. A floor the candidate pool cannot fill is waived out loud — `notes` names it and gives the ceiling it hit — because a silent waiver is how a dead rule survives a release.

---

## 3. Data model

### Pin
```ts
type Pin = {
  id: string;
  title: string;
  description: string;
  topic: Topic;                 // interiors | ceramics | botanicals | ...
  styleTags: string[];          // warm-minimal, earthy, editorial, ...
  creatorId: string;
  image: {
    base: string;               // /pins/{id}-{width}.webp
    widths: number[];           // [480, 960]
    width: number; height: number;
    aspect: number;             // width / height, reserved before load
    dominant: string;           // placeholder background
    lqip: string;               // ~24px blurred data URI
    dhash: string;              // 64-bit perceptual hash (hex)
    embedding: number[];        // 96-d visual signature (prototype)
    family: string | null;      // near-duplicate group, e.g. same upload
  };
  createdAt: number;
  editorial?: boolean;
  stats: { saves: number; likes: number; views: number; };
};
```

### User profile (anonymous in the prototype)
```ts
type Profile = {
  uid: string;
  follows: string[];            // creator ids
  calibration: string[];        // pin ids chosen during onboarding
  saves: { pinId: string; ts: number }[];
  dwell: { pinId: string; ms: number; ts: number }[];
  hiddenPins: string[]; hiddenCreators: string[]; hiddenTopics: string[];
  hiddenFamilies?: string[];    // visual family suppression from a pin hide
  hiddenAt?: Record<string, number>; // "pin:id" | "creator:id" | "topic:id" | "family:id" -> 30-day TTL
  seen: Record<string, number>; // pinId -> last impression ts
  sessionId: string;
};
```

### Event (append-only log)
```ts
type Event = {
  uid: string; sessionId: string; ts: number;
  type: 'impression' | 'open' | 'close' | 'dwell' | 'save' | 'unsave'
      | 'hide' | 'more_like' | 'less_like' | 'search' | 'tune' | 'calibrate';
  pinId?: string;
  position?: number;            // card index on page
  surface?: 'feed' | 'overlay' | 'similar' | 'calibration';
  dwellMs?: number;
  meta?: Record<string, unknown>;
};
```

Impression and dwell events are mandatory. They produce the negative samples (shown-but-ignored, fast-skip) that make ranking trainable and can never be backfilled.

---

## 4. Pipeline

### 4.1 Retrieval — candidate sources with explicit budgets

The prototype scores the full in-scope pool (1,124 pins, brute-force cosine) and assigns provenance for reasons and quota repair. The budget table below is the production target once the pool outgrows one machine:

| Source | Share of pool (target) | Candidates |
|--------|------------------------|------------|
| Interest | ~35% | Top cosine similarity to taste vector, topic-affinity weighted |
| Visual neighbors | ~12% | Nearest neighbors of the 2 most recent saves |
| Following | ~15% | Recent pins from followed creators (legacy profiles only; no follow action in v1) |
| Fresh | ~12% | Inside the fresh band (§4.2), excluding hidden topics |
| Trending | ~10% | High save velocity per 1k views |
| Editorial | ~6% | Human-curated picks |
| Exploration | ~10% | Weighted sample from underrepresented clusters |

The pool is deduplicated by `id` and `family`/dHash before scoring. Production swaps brute-force cosine for an HNSW index (pgvector/Qdrant) but keeps the budget structure.

### 4.2 Scoring — features and default weights

Score in `[0,1]`, then apply multiplicative and additive penalties:

```
score = 0.40 * tune.interest  * interestSim
      + 0.14 * tune.following * follow
      + 0.02 * tune.fresh     * freshness
      + 0.10 * trendVelocity
      + 0.10 * qualityPrior
      + 0.12 * tune.surprise  * surprise

if seen < 24h:  score *= 0.15
if image is not the oldest in its family: score -= 0.06
score = clamp(score, 0, 1)
```

- `interestSim`: cosine(tasteVector, pin.embedding), clamped to `[0,1]`.
- `follow`: 1 for followed creators (legacy profiles only; zero for new visitors, who cannot follow).
- `freshness`: linear decay across the fresh band. The band is `max(72h, 0.1 × corpusSpan)` measured backwards from the newest pin in the library (`freshClock = min(now, newestPublished)`), so a library that pauses publishing keeps a live fresh band instead of a permanently empty one. The weight is a nudge on purpose: the band holds a fifth of the prototype corpus and the score spread at the top of a page is narrow, so at 0.07 a calibrated page took 17 of 20 slots from the band. At 0.02 it takes 9, and the freshness floor still guarantees the rest.
- `trendVelocity`: saves/views normalized against the best save rate on the page.
- `qualityPrior`: editorial flag or save-rate heuristic.
- `surprise`: inverse topic affinity, with a deterministic per-pin jitter.
- User-tunable multipliers (`interest`, `following`, `fresh`, `surprise`, `diversity`) arrive as query parameters and multiply the corresponding weights; defaults are `1.0`. `diversity` drives MMR λ instead of the score.

Fast-skip is logged but not yet scored; it stays a production feature once there is enough dwell volume. Multi-objective note: the prototype uses a weighted blend. Production should train separate heads (save, open/close-up, dwell, hide, fast-skip) and blend them with constrained optimization, so guardrails are explicit.

### 4.3 Assembly — quota-aware selection

1. Sort by score.
2. Greedily select while enforcing C4 (creator cap) and C5 (topic cap), skipping dHash/embedding collisions (C1). Both caps are Discover rules: on a scoped view they are `Infinity`, because the concentration they would suppress is the thing the visitor asked for.
3. Repair quota floors (C2, C3, C6) by promoting the highest-scoring candidates from the required source.
4. Reorder the selected page with MMR to spread visual similarity and keep the same creator from clustering:
   `mmr = (1-λ)·normScore − λ·maxSimilarityToSelected − 0.1·sameCreatorAlreadyPlaced`, with λ from the `diversity` control (default 0.25).
5. Assign reason codes from provenance; mark semantic vs fallback (C9).
6. Apply seen-in-session suppression (C7); slice with cursor. The client sends `exclude` with every already-rendered pin id; the server expands that set to their duplicate families and near-duplicates so pagination cannot repeat a visual.

Cursor is an opaque offset into the ranked list for the current query parameters. Clients must resend the same tuning parameters for subsequent pages; changing tuning resets the cursor.

### 4.4 Reason codes

| Source | Rendered reason |
|--------|-----------------|
| search | Matches “{query}” |
| following | New from {creator} (legacy profiles only) |
| fresh | Recently added |
| trending | Saving fast in {topic} |
| visual | Visually close to “{seed title}” |
| interest | More {topic}, like your saves / In your warm palette |
| exploration | A little outside your usual |
| calibration | From your calibration |
| editorial | Editors’ pick |

### 4.5 Taste model & cold start

- Pin embedding: 96-d signature — LAB color means over a 4×4 grid (48), saturation-weighted hue histogram (16), luminance histogram (16), gradient-energy grid (16), normalized per block then globally. Swappable for CLIP/DINOv2 (768-d) in production without changing the contract.
- Taste vector: recency-decayed weighted mean of saved (1.0), dwelled ≥1.2s (up to 1.6), and calibration (1.3) pin embeddings. Half-life 21 days. L2-normalized; zero vector means "no taste yet."
- Cold start: visual calibration — 18 images, pick ≥3. Calibration choices enter the taste vector at weight 1.3; they do not follow creators behind the visitor's back, so the initial signal is purely visual. Skipping leaves the user uncalibrated: there is no taste vector, so the page leans on editorial, fresh, trending, and exploration sources while readiness stays low.
- Every response returns `profile.readiness` (0–1) and `profile.topTopics` so the UI can show what the feed believes.

---

## 5. API contract

All endpoints are JSON. Anonymous identity is a client-generated `uid` (`guest_…`) passed as a query param or in the body.

### `GET /api/feed`
Query: `uid`, `sid`, `cursor=0`, `limit=24`, `mode=discover` (legacy clients may still send `mode=following`), `topic` (optional), `exclude` (comma-separated pin ids already on screen), `includeSeen=false`, `q` (optional text filter), `interest`, `following`, `fresh`, `surprise`, `diversity` (0–2, default 1).

```json
{
  "items": [{
    "pin": { "...": "Pin" },
    "creator": { "id": "...", "name": "...", "handle": "...", "followed": true },
    "reason": { "code": "visual", "label": "Visually close to “Quiet Corner”", "semantic": true },
    "source": "visual",
    "seen": false,
    "score": 0.723
  }],
  "meta": {
    "nextCursor": "24",
    "total": 132,
    "sourceMix": { "interest": 0.36, "visual": 0.12, "following": 0.16, "fresh": 0.12, "trending": 0.1, "editorial": 0.06, "exploration": 0.08 },
    "contract": {
      "followPct": 0.17, "freshPct": 0.13, "maxPerCreator": 2,
      "maxTopicPct": 0.29, "explorationPct": 0.09, "semanticPct": 0.8,
      "duplicatesOnPage": 0, "pass": true, "scoped": false, "notes": []
    }
  },
  "profile": { "readiness": 0.62, "topTopics": [{ "topic": "interiors", "label": "Interiors", "weight": 0.66 }], "follows": 3, "saves": 9, "calibrated": true }
}
```

The visible label for search matches is ``Matches “{q}”``; other labels follow §4.4.

### Other endpoints
- `GET /api/calibration` → 18 visually diverse pins for onboarding.
- `GET /api/similar?pinId=…&limit=8` → nearest neighbors by embedding, contract-safe.
- `GET /api/me?uid=…` → profile summary plus `calibrationSkipped`, `follows`, and `savedPinIds` for client state hydration.
- `POST /api/event` → append an event; updates seen/dwell/save state.
- `POST /api/feedback` → `{ uid, pinId, action: "save" | "unsave" | "hide" | "more" | "less" | "follow" | "unfollow", scope?, creatorId?, reason? }` (`follow`/`unfollow` are legacy; the v1 UI has no follow action).
- `POST /api/calibrate` → `{ uid, pinIds[] }`; seeds the taste vector.
- `POST /api/reset` → clears a prototype user's state.

Errors: `400` invalid input, `404` unknown pin, `500` with `{ error }`. No silent fallbacks that hide contract failures.

---

## 6. Metrics & guardrails

**Primary:** save rate per impression, pin open (close-up) rate, save-through from open, 7-day return rate.
**Guardrails (block launches, not just dashboards):** hide rate, fast-skip rate (<300ms), repeat-exposure rate, creator concentration, topic entropy, page contract failures, session satisfaction (in-product pulse). Creator concentration is measured as the share of a page coming from distinct makers, not as a Gini: a page where every maker has hit the two-per-creator cap scores 0.00 on a Gini, identical to a page with one maker per slot, so the Gini cannot see the domination this rail exists to catch. Topic entropy is normalised against the length of the page, not against the number of topics on it — divided by log(topic count), a page of two evenly split topics would read as perfectly mixed.
**Health checks before each experiment:** contract pass rate = 100%, median feed latency < 250ms server-side, LCP < 2.5s at p75, layout shift from image loading = 0. The first two are asserted by `npm run contract` on every run: `/api/feed` reports its own duration in a `Server-Timing` header, the suite collects it across every request it makes, and the run fails if the median breaks the budget or if any concurrently served page fails its own contract. The last two are asserted by `npm run perf`, which drives a real browser over cold loads with the cache disabled. It reports LCP median and p75 against the 2.5s budget beside the number this product actually cares about — when the first picture reached the window — because the largest paint on this page is the landing wordmark, the grid starting below the fold. Its shift gate is geometric, not the browser's CLS: it fails a frame that holds a picture for changing height while a visitor has it on screen, because Chrome cannot attribute a layout shift to a node carrying a CSS animation and every card here does, so a control that jumps the grid 359px reads `Chrome CLS 0.0000`. Chrome's own CLS stays in the report as a second witness and fails the run whenever Chrome itself blames a picture box. Both directions are seen failing on purpose: `--control unreserved` has to strip *both* reservations (the frame's `aspect-ratio` and the img's `width`/`height`) before the grid moves, and `--control textshift` moves the grid 282px with no image involved, which the rail must name and still pass.

Ship nothing that lifts saves while failing two guardrails. That trade is the thing this product exists to refuse.

`npm run replay` (`scripts/replay.mjs`) measures those numbers offline instead of arguing about them. It folds `data/events.jsonl` back into visitors with the same reducers the API uses (`lib/feed/state.ts`), re-ranks the moments the app actually chose a page with the clock set to that moment, and scores each page against what the visitor did next within seven days: engagement rate, regret rate (a pin they later hid or downvoted), where the pins they engaged with landed, the contract pass rate, and pages before versus after calibration. `--tune "name:fresh=0.05"` ranks the same history under a candidate blend and prints the deltas, so a weight change arrives with evidence attached. The harness reports its own sample size and refuses to be a gate when the log is mostly automated traffic. On hosted Postgres, events append to the `feed_events` table instead of a file; `npm run pull-events` materializes that table into the same jsonl (`--append` to merge with local history) before a run.

Its final table turns the guardrails into the launch rule above: each blend is scored on the unscoped pages of at least eight cards it would have served, against contract 100%, repeat-exposure ≤2%, topic mix ≥0.70, maker mix ≥0.65, regret ≤2%, and every row gets a ship-or-die verdict, with the two-guardrail trade called out explicitly. The two variety limits are measured off the shipped blend (0.80 and 0.78 on this corpus) rather than assumed, because a limit the product itself fails is not a gate. A rail with nothing to judge prints `—` and is named as unmeasurable — regret is unknown here, since the log contains no rejections at all. Both failure paths are proved, not asserted: a fresh-heavy blend that cannot fill the near-duplicate quota fails the contract rail at 20.7%, and ranking with `seen` emptied, which is what a lost store write does, puts 52.3% of slots inside the rest window while the contract column still reads 100%.

---

## 7. Prototype scope

| Area | Implemented here | Production swap |
|------|------------------|-----------------|
| Embeddings | Real 96-d visual signature computed with sharp | CLIP/DINOv2 via batch worker |
| Retrieval | Brute-force cosine over ~600 pins | HNSW index (pgvector/Qdrant), sharded |
| Ranking | Two-stage, weighted blend, MMR, hard invariants | Trained multi-head ranker + constrained optimizer |
| Storage | JSON snapshot + local event log in dev; Neon Postgres (`feed_state`, plus an append-only `feed_events` log) when `DATABASE_URL` is set, with Vercel Blob as a fallback | Kafka (or Kinesis) + feature store; managed Postgres remains the system of record |
| Identity | Anonymous `uid` in localStorage | Accounts + OAuth |
| Ads | None (cap reserved in contract) | Labeled, excluded from quotas |
| Moderation | Hide/report UI only | Policy classifiers + human review |

### Running it
```bash
npm install
npm run dev            # http://localhost:3010
```

The dataset (`data/pins.json`, `data/creators.json`, `data/calibration.json`) and image derivatives (`public/pins/*.webp`) are checked in, so the app runs without network access. Rebuild the corpus only when changing it:
```bash
npm run fetch-images   # curated Unsplash corpus, validated locally
npm run fetch-more     # CC0 photography from Wikimedia Commons (Unsplash imports)
npm run sheet          # optional: contact sheets for corpus review
npm run seed           # embeddings, hashes, LQIP, dataset + calibration
```

`data/users.json` and `data/events.jsonl` are created at runtime and are safe to delete to reset all demo users; on hosted Postgres the same event history lives in `feed_events` and `npm run pull-events` re-materializes it locally; `npm run prune-events -- --days <N>` deletes hosted rows older than the window — pull first, so a pruned window has been replayed at least once. Locally every visitor shares the one users file, so a write takes `data/users.lock` for the whole read-modify-write and replaces the file in a single rename; on Blob the same guarantee comes from the ETag each write carries. Seen resting (C7) depends on it — if another process can overwrite a record, the feed re-serves pins from minutes ago — so `npm run contract` runs a second writer against the live app and asserts neither side loses.

---

## 8. Non-goals (v1)

- Training a learned ranker (no impression volume yet; log now, train later).
- Real-time collaborative filtering across users.
- Comments, DMs, or full social features; this contract concerns the discovery feed.
- Multi-region infrastructure, CDN tuning, and ad auctions.

## 9. Open decisions

- Following is resolved: removed from the interface on purpose, so a visit stays short and finite rather than a subscription loop. The API keeps `mode=following`, the following floor, and follow/unfollow feedback for legacy profiles; new visitors cannot follow.
- Whether creators can opt out of embedding-based similarity (attribution/consent question).
- Exploration policy: epsilon-greedy per slot vs. budget per page (prototype: budget).
- Satisfaction labeling cadence (prototype: no survey; instrument hooks only).
