# Visualize — a five-minute visual feed

Most social apps are designed to hold you. Visualize is designed to give you back.

Open it, see things you actually like, save a couple, close it. No autoplay, no countdowns, no feed engineered to turn five minutes into fifty. Just a short, high-signal page ranked by the colour, light, and composition you gravitate toward — with rules that keep it varied, repeat-free, and yours. The grid is image-first: no captions, chips, or hover walls. Every pin can explain itself on demand. Every page reports whether its contract passed. The controls change the mix; they cannot tune away the rules.

![Visualize desktop feed](docs/screenshots/desktop-feed.png)

## The point

The feed is not the product. The five minutes are.

Most discovery products measure success by session length, so they get very good at extending sessions. That metric rewards the wrong things: repetition, outrage, cliffhangers, and a page that never quite feels finished. Visualize is built around a different promise: **a small number of things worth your attention, then permission to leave.**

- **Less distracting by design.** No autoplay, no motion that chases the scroll, no red badges, no streak counters. Images, a few honest controls, and an end.
- **It knows what you like, not what keeps you here.** Ranking is driven by the visual taste you actually expressed — calibration picks, saves, and deliberate dwell — not by what held your attention longest.
- **Finite, not endless.** The corpus is finite, the feed ends with an explicit end card, and the interface tells you when you have seen the shape of your taste. A good visit ends.
- **It shows its work, quietly.** Every pin can state why it is on the page, but the explanation stays behind a menu instead of sitting on the art.
- **The rules are visible.** A live contract reports freshness, exploration, repeats, and caps. You can inspect the page, not just consume it.

## Why this exists

Most recommendation feeds are optimized for time-on-app. Visualize optimizes for a good five minutes, then gets out of the way. That flips the design order:

1. **Constraints before scores.** Dedupe, creator caps, topic caps, freshness and exploration floors decide what is allowed on a page. The ranker only decides order.
2. **Taste is visual and inspectable.** A 96-d signature of palette, luminance, and composition drives similarity. Saves, dwell, and an 18-image calibration build the taste vector.
3. **Every item can explain itself.** Reason codes are a first-class output, surfaced behind the pin menu rather than printed over the art.
4. **Negative signals are first-class.** Hides, "less like this," and seen markers act as filters, not tie-breakers.
5. **The user sets the mix.** Taste match, freshness, surprise, and visual variety are sliders. The contract survives all of them.
6. **The visit has an end.** Seen pins rest for two hours, pages finish, and the end card says so. There is no engagement objective asking the ranker to prevent closure.

The full contract is in [SPEC.md](SPEC.md). The plain-language algorithm walkthrough is in [docs/how-the-feed-works.md](docs/how-the-feed-works.md).

## What is implemented

- **Masonry discovery feed** with shortest-column layout, cursor pagination, LQIP placeholders, responsive image sets, and a clean image-first grid. Reasons and actions live behind the pin menu (a bottom sheet on mobile), not on top of the art. A full-screen pin overlay adds nearest-neighbour suggestions.
- **Two-stage ranker**: candidate scoring over the in-scope corpus, then quota-aware assembly, duplicate suppression, and MMR reordering with a creator-spread penalty.
- **Feed contract v1**: creator cap (2), topic cap (30%), fresh/exploration floors, duplicate families, seen suppression, reason coverage, and per-page pass/adjusted reporting. Following was removed from the interface on purpose — the visit is finite, not a subscription loop — so the following floor and `mode=following` remain in the API for legacy profiles only.
- **Visual cold start**: an 18-image calibration grid. Pick at least three; Visualize builds your initial taste vector without auto-following creators behind your back.
- **Tunable feed**: four sliders (taste match, freshness, surprise, visual variety) plus an include-seen switch, debounced and reflected in the page without violating invariants.
- **Feedback loop**: save/unsave, more/less like this, hide pin/creator/topic, impressions, opens, and dwell, persisted to the local JSON store in development and Neon Postgres in production; the append-only event log lands in `data/events.jsonl` locally and in Postgres (`feed_events`) in production, and `npm run pull-events` brings the hosted history back for replay. Hiding a pin also suppresses its visual family; hides expire after 30 days; "less like this" demotes the surrounding cluster.
- **Quiet accounts and member galleries**: handle + password accounts (scrypt hashes, HMAC-signed `HttpOnly` session cookies) sit beside anonymous browsing. Uploads are indexed into the live feed (capped at 20 per account), and `/u/[handle]` shows a member's uploads and taste summary; saved pins stay private to their owner.
- **Scoped views**: search and topic filters. You narrowed the page on purpose, so the creator and topic caps and the floors lift there and the page fills; dedupe and reasons never lift.
- **A real ending**: seen pins rest for two hours, each page reports its contract, and an end card closes the visit instead of manufacturing another loop.
- **A wordmark, then the work**: the first screen is just the Visualize wordmark, centered and quiet. Scrolling or swiping brings the visual feed into view — no hero card, no marketing copy, no call to action.
- **Visuals first**: one scroll below the wordmark is the grid, with the header and topic chips as the only chrome above the images. The page copy and live contract ledger wait behind a quiet info button, so nothing stands between you and the art until you ask for it.
- **Light and dark, remembered**: a header toggle flips the whole interface in place. The first visit follows your system preference, the choice is kept locally, and the theme is applied before first paint so reloads do not flash.
- **Dot, on-device**: a small period with opinions rides the right edge of every pin. Expand it and it becomes a chat sheet that answers "why this?", "how was it shot?", "where is this?", "what works?", "who made it?" — or anything you type. In the feed it waits in the corner, quipping about hovered pins while pages load. Its panel names the pin it is talking about, and says so when that pin is only the last one your cursor touched rather than one you opened. Answers are composed locally from embedding-derived visual facts and the ranker's stated reason; locations are offered as hunches, and one tap sends Dot to sleep.

## How it works, in one breath

Every pin becomes a 96-number fingerprint of colour, light, and composition. Visualize averages the fingerprints you respond to, filters out what the contract forbids, scores the rest on taste, freshness, quality, and novelty, then assembles a page under fixed quotas and caps before spreading similar images apart. It is a curator with a written rulebook, not a slot machine. The long version is in [docs/how-the-feed-works.md](docs/how-the-feed-works.md).

| About this page | Tuning |
|---|---|
| ![About drawer](docs/screenshots/desktop-about.png) | ![Tuning drawer](docs/screenshots/desktop-tune.png) |

| Pin detail | Mobile |
|---|---|
| ![Pin modal](docs/screenshots/desktop-modal.png) | ![Mobile feed](docs/screenshots/mobile-feed.png) |

| Dot on the pin | Dot on a phone |
|---|---|
| ![Dot chat sheet](docs/screenshots/desktop-dot.png) | ![Dot sheet on mobile](docs/screenshots/mobile-dot.png) |

Reasons, copy, and controls are on demand. The info button beside the topics opens the explanation and the live page ledger; the pin menu holds more like this, hide pin, hide creator, and hide topic (a bottom sheet on mobile).

| Pin menu | Mobile sheet |
|---|---|
| ![Pin menu](docs/screenshots/desktop-menu.png) | ![Mobile pin menu](docs/screenshots/mobile-menu.png) |

## Run it

Requires Node 20+.

```bash
npm install
npm run dev
```

Open <http://localhost:3010>. The dataset and image derivatives are checked in, so no network or seeding step is needed. The library is 1,124 pins across 32 visual categories (plus live user uploads, capped at 20 pins per account).

To rebuild the corpus:

```bash
npm run fetch-images    # curated image corpus
npm run fetch-more      # CC0 photography from Wikimedia Commons (Unsplash imports)
npm run fetch-unsplash  # Unsplash API top-up for thin boards (requires UNSPLASH_ACCESS_KEY)
npm run sheet           # optional contact sheets
npm run seed            # embeddings, hashes, LQIP, calibration set
npm run embed-clip      # offline 512-d CLIP ViT-B/32 semantic embeddings (data/clip.json)
```

The expanded corpus combines CC0 / public-domain photography from Wikimedia Commons and Unsplash-licensed photography (self-hosted); per-image credits and licenses are in [scripts/corpus/CREDITS.md](scripts/corpus/CREDITS.md).

Local runtime state lives in `data/users.json` and `data/events.jsonl`; both are gitignored and safe to delete. Hosted deployments cannot write to the serverless disk, so when `DATABASE_URL` is present each visitor's profile becomes one row in Neon Postgres (`feed_state`, keyed by `user:<uid>`, with a JSONB record and a numeric version), and every feed event appends one row to an append-only `feed_events` table in the same database — `npm run pull-events` writes that table back out as `data/events.jsonl` (`--append` to merge with local history) so the replay harness reads production traffic as-is, and `npm run prune-events -- --days 90` caps the table's growth — pull before pruning, so a window is always replayed before it is deleted. When `DATABASE_URL` is absent but `BLOB_READ_WRITE_TOKEN` is present, older environments keep one private Vercel Blob at `users/<uid>.json` and no event log; Postgres wins when both are configured so a suspended Blob store cannot shadow the replacement. Concurrent writes settle per environment: on Postgres or Blob a write carries the version or ETag it read, so the loser retries against the newer record; locally every visitor shares one file, so a write holds `data/users.lock` for the whole read-modify-write and lands through a rename that never leaves a half-written store behind. Either way a second tab, or the contract suite running against a live browser, cannot drop a change the other one made. The in-app **Reset demo user** rebuilds the profile through calibration either way.

Account sessions are HMAC-SHA256 cookies signed with `AUTH_SECRET`. When it is unset the signing key is derived from `DATABASE_URL` or `BLOB_READ_WRITE_TOKEN`; in production with none of the three configured the server throws rather than signing sessions with a known public literal. Local development with no env vars at all still uses a fixed development key so `npm run dev` works out of the box.

Sign-in and registration are rate-limited in memory per IP: 10 attempts per 15 minutes per handle from one IP, 50 per IP, and 10 registrations per hour per IP, answering `429` with `Retry-After`. The counter is process-local, so it throttles one attacker per instance rather than promising a global cap.

Every response also carries baseline security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` with a CSP `frame-ancestors 'none'`, `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`, and HSTS.

If the store refuses service (paused, unreachable, or a lost write after retries) the API answers `503` with `code: storage-suspended | storage-unreachable | storage-conflict` instead of a bare `500`, and `/api/me` reports the same status so the page shows an offline strip rather than treating a returning visitor as new. `GET /api/health` probes the store directly: `{"ok":false,"mode":"postgres","storage":"unreachable","read":"ok","write":"unreachable","detail":"write: …"}`. Both halves are measured on purpose. A store that answers reads but refuses writes is the failure a read-only probe reports as healthy while every save fails — the split is the only way `read: ok · write: unreachable` can be seen without account access. The host's own words are what makes it actionable, so every non-conflict storage failure is logged as `storage <failure>: <message>` and lands in `vercel logs`; a `503` whose text is deliberately polite to the visitor no longer has to be the only clue.

## Verify

```bash
npx tsc --noEmit
npm run build
npm run dev          # in another shell
npm run contract     # the ranking rules, asserted against the running app
npm run replay       # the past week of visits, re-ranked and scored
npm run perf         # LCP and image-loading shift, in a real browser
```

GitHub Actions runs the typecheck, the build, and the contract suite on every push and pull request: `npx tsc --noEmit`, `npm run build`, then `npm run contract` against a freshly started production server on port 3010.

`scripts/contract-check.mjs` is the contract as executable text: 25 curated checks over determinism, dedupe, caps, floors, hide expiry, seen resting, half-life decay, pagination overlap, reason coverage, a second process writing the store at the same time, 24 visitor sessions running concurrently, and two concurrent profile edits on one account, plus a fuzzer that seeds random visitor profiles and random tune/search/topic requests and asserts the same invariants. Time rules are tested by writing back-dated visitor records into the local store, so no check waits for a clock. `npm run contract -- --fuzz 120` replays a fixed seed; `--fuzz-seed 424242` moves on to a different hundred visitors. Point it at a hosted app with `npm run contract -- --base https://…`; the seed-only checks report SKIP there because hosted state lives in Blob.

The last check is SPEC §6's health budget, measured rather than asserted: `/api/feed` reports its own duration in a `Server-Timing` header and the suite collects it from every request it makes, then fails if the median is over 250ms. A passing run prints the distribution, currently `100 pages ranked, median 22.4ms, p75 35.1ms, p95 55.6ms, slowest 64.8ms` against the dev server — which compiles routes on demand and is slower than the deployed path, so the number is a ceiling, not a promise.

`npm run replay` answers the other question: was the page any good? It rebuilds each visitor from the append-only event log — local history, or hosted history fetched with `npm run pull-events` — with the production reducers, re-ranks the moments the app actually chose a page with the clock set back to that moment, and scores those pages against what the visitor did next. Add `--tune "fresh 0.05:fresh=0.05"` and the same history is ranked under a candidate blend, with deltas. It also prints the sample it is judging, because a harness that flatters a thin log is worse than no harness.

The last table is a gate, not a dashboard. Every blend is judged against SPEC §6's guardrails on the unscoped pages it would have served — contract pass rate, rest-window repeats, topic mix, maker mix, regret — and each row is told ship or die by *"ship nothing that lifts saves while failing two guardrails"*. The topic and maker limits were measured off the shipped blend rather than assumed: it sits at 0.80 topic mix and 0.78 maker mix, and the limits are cut at 0.70 and 0.65, below every blend tried so far. SPEC's creator-concentration Gini was dropped on the evidence, not on taste — a page where every maker has hit the two-per-creator cap scores 0.00 on a Gini, identical to a page with one maker per slot, which is the domination the rail exists to catch. Two things the run is proved to notice: a `--tune` that cannot fill the near-duplicate quota fails the contract rail outright (20.7%), and ranking with a visitor's `seen` map emptied — what a lost store write does — serves 52.3% of slots from the rest window while the contract column still reads 100%. Regret prints `—` because the log holds no rejections at all; an empty rail is reported as unknown rather than as a pass.

`npm run perf` (`scripts/perf-check.mjs`) is the browser half of SPEC §6 — LCP under 2.5s at p75, and zero layout shift from image loading — measured on cold loads with the cache turned off, in a throwaway browser profile, at 1440×1000 and 390×844. A passing default pass reads `desktop · LCP median 360ms, p75 368ms · first picture on screen median 675ms` and `mobile · LCP median 324ms, p75 328ms · first picture 690ms`. The largest contentful paint on this page is the landing wordmark (`span.kinetic-letter`), because the first viewport *is* the wordmark and the grid begins below the fold — so the harness reports the number a visual feed actually cares about next to the one the industry agrees on. `--net fast3g` is the pass that resembles a phone, and it is the one to watch: `LCP p75 2400ms, first picture on screen 7107ms` — the budget holds, with 100ms of margin at p75, and the slowest single cold load in that pass was 2640ms, which is exactly what a p75 budget is for.

The shift rail measures geometry rather than trusting the browser's CLS, because Chrome cannot see the failure this rail exists to catch. A layout shift is attributed only to a node carrying no CSS animation, and every card here carries `pin-rise` with `both` fill, which stays attached after it ends. Proved on the page: `--control unreserved` makes every frame a visible 140px box until its picture arrives, the grid then jumps up to 359px with the visitor looking at it, and the report prints `jump from image loading: 11 sample(s), worst 359px · Chrome CLS 0.0000` — the same observer on a page holding one `<p>` does report that paragraph. So the harness samples `offsetTop`/`offsetHeight` every 100ms and charges a jump to the pictures only when a frame that holds one changed height on screen; Chrome's own CLS stays in the report as a second witness and fails the run if Chrome itself blames a picture box. The promise being measured is worth one plain 260px box: the space is reserved twice, by the frame's `aspect-ratio` *and* by the `img`'s `width`/`height`, and the control has to strip both before anything moves — which is also the separate structural rail, and it catches that run at 110 cards served without a reserved box.

The other direction is proved too. `--control textshift` inserts a 260px banner inside each column, a real and visible 282px jump, and the rail files it under *not from images* while the image count stays at zero and the run still passes. A gate about pictures cannot be closed by a font swap, a reflowed header, or a banner someone forgot to reserve space for.

The contract suite asserts the page rules against the running app (`npm run contract`): 20 cards on the first page, every loaded card visually unique through infinite scroll, a fresh band and exploration budget met, 0 repeated families, and per-page contract pass on Discover, search, and topic views. The legacy `mode=following` API path is still covered for stored profiles, though the interface no longer offers a follow action.

API checks:

```bash
curl 'http://localhost:3010/api/feed?uid=demo&sid=s1&limit=20' | jq '.meta.contract'
curl 'http://localhost:3010/api/feed?uid=demo&sid=s1&topic=ceramics' | jq '.items[].reason'
curl 'http://localhost:3010/api/feed?uid=demo&sid=s1&q=ceramic' | jq '.meta.contract'
```

## Repository map

```
app/                 Next.js App Router pages, layout, icons, API routes
components/          Header, masonry feed, pin card, modal, calibration, tune drawer
lib/feed/            types, data loading, 96-d embeddings, store, ranker, contract
lib/api/, lib/agent/ route helpers (storage settlement, rate limit) and Dot, the on-device companion
.github/workflows/   CI: typecheck, build, and the contract suite against a started server
data/                pins, creators, calibration set (runtime user state gitignored)
public/pins/         responsive WebP derivatives + LQIP data
scripts/             fetch-images, fetch-more-images, contact-sheet, seed, contract-check, replay, pull-events, prune-events, perf-check
docs/                screenshots, algorithm walkthrough, architecture notes
SPEC.md              feed contract v1 (source of truth)
```

## What Visualize is not

- Not a watch-time maximizer. There is no objective that rewards keeping you past the point of usefulness.
- Not a notification machine or a daily-habit loop. The product earns a short visit, not a compulsion.
- Not an infinite identity feed. It is a visual brief you can finish.
- Not a black box. The visual signal is inspectable, the scoring terms are named, and every pin can state its provenance.

## Roadmap

The deterministic ranker and contract tests stay the moat. Next, in order:

1. **Offline replay and evaluation harness** — done: `npm run replay` folds the real event log back into visitors, re-ranks the moments the app chose a page, and scores each page against what the visitor did next, so a weight change ships with measurements instead of an opinion. The log is still mostly automated traffic, and the harness says so on every run. Its first measurement earned its keep: 99 impressions re-served a pin inside the two-hour rest window, which turned out to be the local store losing whole visitor records to a concurrent writer, not the ranker — now a contract check.
2. **CLIP semantic channel** — done: offline 512-d CLIP ViT-B/32 (`Xenova/clip-vit-base-patch32`) image embeddings are generated by `npm run embed-clip` into `data/clip.json` (per-vector int8 quantized, ~600 KB) and blended behind `lib/feed/embeddings.ts` (35% 96-d style + 65% 512-d CLIP) without rewriting ranking or adding runtime ML dependencies. `lib/feed/insight.ts` and duplicate detection keep using the 96-d style fingerprint.
3. **Bot swarm under load** — done (local and hosted Neon Postgres): `npm run contract` runs 24 visitor sessions at once, each firing its impression burst, save, hide and re-rank in the same overlap a real room produces, and asserts that every page passed its contract and that no session lost a write. Verified against production (`https://visualize-steel-eta.vercel.app`, Neon Postgres): 24 sessions, 72 pages, 288 writes, 0 lost records, and 114 pages ranked at `median 14.3ms, p75 24.0ms, p95 126.3ms, slowest 198.6ms` (inside the 250ms budget).
4. **Kafka/Qdrant/microservices only when demand is real** — event volume or learned-model complexity, not architecture envy.

Reference-system notes are in [docs/architecture-notes.md](docs/architecture-notes.md).

## Handoff

Picking this project up cold? Read [HANDOFF.md](HANDOFF.md) first. It is a single
self-contained brief: current state, repo/environment, the feed architecture map, the
content-pipeline recipes (add-a-topic vs top-up-existing), the open Unsplash work with its
unresolved decisions, verification gates, and the hard constraints. Sections 7–10 are the
part that is unfinished.

If Visualize works, you leave with a few things you genuinely like — and no urge to check again ten minutes later.
