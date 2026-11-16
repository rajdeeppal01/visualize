# Muse — a visual feed with a contract

A Pinterest-class visual discovery interface built around a different question: not *what will keep someone scrolling*, but *what deserves to appear on this page*.

Muse ranks by the colour, light, and composition you gravitate toward, then applies a set of invariants that scores cannot override. The grid is image-first: no captions, chips, or hover walls. Every pin can explain itself on demand. Every page reports whether its contract passed. The controls change the mix; they cannot tune away the rules.

![Muse desktop feed](docs/screenshots/desktop-feed.png)

## Why this exists

Most recommendation feeds are optimized for time-on-app. That objective works, and it is exactly the thing a better discovery product has to refuse. Muse flips the order:

1. **Constraints before scores.** Dedupe, creator caps, topic caps, freshness and following floors decide what is allowed on a page. The ranker only decides order.
2. **Taste is visual and inspectable.** A 96-d signature of palette, luminance, and composition drives similarity. Saves, dwell, and a 12-image calibration build the taste vector.
3. **Every item can explain itself.** Reason codes are a first-class output, surfaced behind the pin menu rather than printed over the art.
4. **Negative signals are first-class.** Hides, "less like this," and seen markers act as filters, not tie-breakers.
5. **The user sets the mix.** Taste match, following, freshness, surprise, and variety are sliders. The contract survives all of them.

The full contract is in [SPEC.md](SPEC.md). The plain-language algorithm walkthrough is in [docs/how-the-feed-works.md](docs/how-the-feed-works.md).

## What is implemented

- **Masonry discovery feed** with shortest-column layout, cursor pagination, LQIP placeholders, responsive image sets, and a clean image-first grid. Reasons and actions live behind the pin menu (a bottom sheet on mobile), not on top of the art. A full-screen pin overlay adds nearest-neighbour suggestions.
- **Two-stage ranker**: candidate scoring over the in-scope corpus, then quota-aware assembly, duplicate suppression, and MMR reordering with a creator-spread penalty.
- **Feed contract v1**: creator cap (2), topic cap (30%), following/fresh/exploration floors, duplicate families, seen suppression, reason coverage, and per-page pass/adjusted reporting.
- **Visual cold start**: a 12-image calibration grid. Pick at least three; Muse builds a taste vector and auto-follows the creators you chose.
- **Tunable feed**: five score multipliers plus an include-seen switch, debounced and reflected in the page without violating invariants.
- **Feedback loop**: save/unsave, more/less like this, hide pin/creator/topic, follow/unfollow, impressions, opens, and dwell, persisted to a JSON store and an append-only event log.
- **Scoped views**: search, topic filters, and Following mode. Floors become best-effort and are labelled as scoped; caps, dedupe, and reasons still hold.
- **Visible contract**: a live ledger in the hero, a page strip above the grid, and a full metrics card in the tuning drawer.

| Tuning | Pin detail | Mobile |
|---|---|---|
| ![Tuning drawer](docs/screenshots/desktop-tune.png) | ![Pin modal](docs/screenshots/desktop-modal.png) | ![Mobile feed](docs/screenshots/mobile-feed.png) |

Reasons and controls are on demand. The desktop menu and the mobile bottom sheet show the same four actions: more like this, hide pin, hide creator, hide topic.

| Pin menu | Mobile sheet |
|---|---|
| ![Pin menu](docs/screenshots/desktop-menu.png) | ![Mobile pin menu](docs/screenshots/mobile-menu.png) |

## Run it

Requires Node 20+.

```bash
npm install
npm run dev
```

Open <http://localhost:3010>. The dataset and image derivatives are checked in, so no network or seeding step is needed.

To rebuild the corpus:

```bash
npm run fetch-images   # curated image corpus
npm run sheet          # optional contact sheets
npm run seed           # embeddings, hashes, LQIP, calibration set
```

Runtime state lives in `data/users.json` and `data/events.jsonl`; both are gitignored and safe to delete. The in-app **Reset demo user** rebuilds the profile through calibration.

## Verify

```bash
npx tsc --noEmit
npm run build
```

The verified prototype currently returns, for a calibrated demo user on Discover: **35% following · 50% fresh · 0 repeated families · 80%+ semantic reasons · contract passing**, with 20 cards on the first page and every loaded card visually unique through infinite scroll.

API checks:

```bash
curl 'http://localhost:3010/api/feed?uid=demo&sid=s1&limit=20' | jq '.meta.contract'
curl 'http://localhost:3010/api/feed?uid=demo&sid=s1&mode=following' | jq '.items[].reason'
curl 'http://localhost:3010/api/feed?uid=demo&sid=s1&q=ceramic' | jq '.meta.contract'
```

## Repository map

```
app/                 Next.js App Router pages, layout, icons, API routes
components/          Header, masonry feed, pin card, modal, calibration, tune drawer
lib/feed/            types, data loading, 96-d embeddings, store, ranker, contract
data/                pins, creators, calibration set (runtime user state gitignored)
public/pins/         responsive WebP derivatives + LQIP data
scripts/             fetch-images, contact-sheet, seed, fetch-fonts
docs/                screenshots and architecture notes
SPEC.md              feed contract v1 (source of truth)
```

## Roadmap

The deterministic ranker and contract tests stay the moat. Next, in order:

1. **Offline replay and evaluation harness** over logged events. Gate changes on contract pass rate, hide rate, repeat rate, calibration convergence, and human relevance — not a single AUC.
2. **CLIP semantic channel** behind the existing embedding interface, so style (our 96-d vector) and content (objects/materials) can be blended without rewriting ranking.
3. **Bot swarm as an invariant fuzzer** once the API stabilizes: synthetic sessions that assert caps, dedupe, floors, and reason coverage never break under load.
4. **Kafka/Qdrant/microservices only when demand is real** — event volume or learned-model complexity, not architecture envy.

Reference-system notes are in [docs/architecture-notes.md](docs/architecture-notes.md).
