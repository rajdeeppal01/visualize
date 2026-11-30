# HANDOFF — Visualize (working title; dir `muse/`)

> Purpose: let another agent pick this up cold and finish it correctly. Read this whole
> file before touching code. Sections 7–10 are the part that is actually unfinished.

Last updated: 2026-11-30 · HEAD commit: `0787af0` · branch `main` (tracks `origin/main`)

---

## 1. TL;DR — what to do next

The app is **shipped, deployed, and green**. The only in-flight request is **adding
Unsplash-sourced images to thin boards** (Makeup=10, Jewelry=15). The user explicitly
chose **Unsplash** (rejected Pexels). A license/architecture decision was still open when
handoff happened — see **§7** and resolve it with the user before writing code.

---

## 2. What this product is

- A **taste-first visual inspiration feed** (Pinterest-like) built for **five-minute
  visits**, low distraction, image-first grid.
- The **moat is a deterministic feed contract**: no repeats/near-dupes per page, ≤2 pins
  per maker, ≤30% per topic, fresh + exploration floors, scoped views (chip/search/
  following) that fill rather than truncate, hide-expiry, taste decay. Everything is
  computed from a checked-in dataset — **no runtime ML, no network needed to run**.
- "dot" is a small SVG companion mascot with a local (non-LLM) answer engine. Its shape
  and placement are **deliberate** — do not restyle it into a pill/bar without asking.

---

## 3. Repo & environment

- **Local path:** `C:/Users/rajde/Documents/Qoder/2026-11-16/4fb25368/muse`
- **Git rule:** ALWAYS use `git -C "C:/Users/rajde/Documents/Qoder/2026-11-16/4fb25368/muse" …`
  — the Bash cwd can otherwise resolve to the user's home repo.
- **Remote:** `https://github.com/rajdeeppal01/visualize.git` (PRIVATE). Push to `main`.
- **Production:** `https://visualize-steel-eta.vercel.app` — auto-deploys on every push to
  `main`.
- **Stack:** Next.js 16.4.6 (App Router, Turbopack), React 19.3.1, TypeScript 5.9 strict,
  `sharp` for image processing. No DB ORM — raw `@neondatabase/serverless`.
- **Ports / scripts (`package.json`):**
  - `npm run dev` → `next dev -p 3010`
  - `npm run build` → `next build`
  - `npm run start` → `next start -p 3010`
  - `npm run seed` → regenerate `data/*` + all `public/pins/*.webp`
  - `npm run fetch-more` → `scripts/fetch-more-images.mjs` (CC0 from Wikimedia)
  - `npm run contract` → `scripts/contract-check.mjs` (needs a server on :3010)

### Persistence (state store)
- `lib/feed/store.ts` picks a backend by env var (read at boot):
  - `DATABASE_URL` present → **Neon Postgres** (table `feed_state`, JSONB record, bigint
    version compare-and-swap). This is what **production** uses.
  - else `BLOB_READ_WRITE_TOKEN` → Vercel Blob (legacy, still wired).
  - else → **file store** `data/users.json` guarded by a `data/users.lock` writer lock.
- `.env.local` (gitignored) currently has only `VERCEL_OIDC_TOKEN` → **local runs use the
  file store**, which is what the contract suite's seed checks require. Do not add a
  `DATABASE_URL` to `.env.local` when running contract-check locally.
- Health probe: `GET /api/health` → `{"ok":true,"mode":"file|postgres",...}`.
- APIs: `/api/feed`, `/api/feedback`, `/api/event`, `/api/calibrate`, `/api/me`,
  `/api/similar`, `/api/reset`, `/api/landing`, `/api/calibration`.
  **Auth is anonymous**: `uid` is a random id in the browser's localStorage
  (`visualize.uid`); the server only checks presence/length, NOT identity. Real accounts /
  durable friend profiles are a known open item (§8).

---

## 4. Current state (verified)

- **Corpus:** 822 pins · **28 topics** · 55 creators · 5 intentional visual duplicates +
  image families so the dedupe invariant has something real to act on.
- **Topics:** interiors, architecture, ceramics, objects, botanicals, art, fashion,
  portraits, food, ritual, travel, landscapes, water, desert, night, street, wildlife,
  workspace, autos, music, **sports, makeup, pets, gardens, books, winter, drinks,
  jewelry** (bold = added this session).
- **Verification at HEAD (local build):** `tsc` clean · `next build` clean · contract
  **25/25** · browser suite **17/17**.
- **Docs already in repo:** `README.md`, `SPEC.md` (the feed contract),
  `docs/architecture-notes.md`, `docs/how-the-feed-works.md`, `scripts/corpus/CREDITS.md`.

---

## 5. Architecture map (the files that matter)

- `lib/feed/types.ts` — `TopicId` union, `FeedItem`, `PublicImage`, event/state types.
- `lib/feed/topics.ts` — `TOPICS` (id/label/blurb), `TOPIC_LABEL`, `TOPIC_ALIASES`
  (`Record<TopicId, string[]>` — adding a TopicId REQUIRES an aliases entry or tsc fails).
- `lib/feed/data.ts` — loads `data/pins.json`, creator map, `toPublicPin`.
- `lib/feed/rank.ts` — two-stage ranking + the contract (caps, floors, scoped views).
  Topic cap = `floor(limit*0.3)`; creator cap = 2; both waived on scoped views.
- `lib/feed/store.ts` — backend selection, CAS writes, file lock, typed `StorageError`.
- `lib/feed/state.ts` — `applyEvent` (save/hide/follow/more/less → visitor record).
- `lib/agent/dot.ts` — dot's local answer engine (uses `TOPIC_LABEL`).
- `components/` — `TopicBar` auto-renders every `TOPICS` entry (so taxonomy = chips, free),
  `PinModal`, `DotDock`/`DotFace`/`DotChat`, `Header` (optimistic follow count),
  `ProfilePanel`, `TunePanel`, `Calibration`, `Landing`.
- `app/page.tsx` — the whole client orchestration; optimistic follow toggle w/ rollback.
- **Generated — never hand-edit:** `data/pins.json`, `data/creators.json`,
  `data/calibration.json`, `public/pins/*.webp`.

---

## 6. How the content pipeline works (to add/top up pins)

There are **two** kinds of change:

### A. Add a brand-new topic (needs taxonomy + seed code + images)
1. `lib/feed/types.ts`: add id to `TopicId`.
2. `lib/feed/topics.ts`: add a `TOPICS` entry AND a `TOPIC_ALIASES[id]` list.
3. `scripts/seed.mjs`: add `DESCRIPTIONS[id]` (4 lines), `TOPIC_TAGS[id]`, new `CREATORS`
   (`cNN`, handle, hue, bio), and `CREATOR_BY_TOPIC[id] = ['cNN','cMM']`.
4. `scripts/fetch-more-images.mjs`: add `PLAN[id]` (target + queries), `RULES[id]`
   (allow/deny regex gate), `TOPIC_HINTS[id]` (scoring).
5. Source images: `node scripts/fetch-more-images.mjs --topic=id` (writes to
   `public/pins/raw/more/` + appends `scripts/corpus/more.json` + rewrites `CREDITS.md`).
6. Rebuild: `node scripts/seed.mjs` (extra pins continue ids from `p-142`…) → data + webp.

### B. Top up an EXISTING topic (NO code change)
Just raise/keep `PLAN[id].target` and run `node scripts/fetch-more-images.mjs --topic=id`
→ reseed → verify. Taxonomy/seed already know the topic.

**Gotchas in `fetch-more-images.mjs`:**
- It only sources from Wikimedia Commons **`incategory:"Images from Unsplash"`**, license
  must be CC0/PD, min width 900 / short side 560, aspect 0.6–1.85, plus a per-topic
  title allow/deny gate and a dHash(≤6) dedupe.
- Run with `--topic=x` for targeted work. Running with **no `--topic`** refills **every**
  topic below target at once (slow; wasted makeup retries). Keep targeted runs.
- After tightening a topic's `RULES`, re-run that `--topic`: the `previous` list is
  re-filtered through `titleAllowed`, so newly-rejected images drop out and the deficit is
  backfilled. (This is how Sports/Books/Gardens/Jewelry strays were removed.)

---

## 7. ★ PENDING: Unsplash integration (the open work)

**Goal:** fill thin boards — **Makeup (10 → ~30)** and **Jewelry (15 → ~30)** — from
Unsplash, because the CC0-Unsplash-subset pool is genuinely exhausted there (verified by
two wide query sweeps: 0 new makeup beyond 10; Commons-wide makeup/jewelry yields only
~7–11 usable and they're low-res/CC-BY).

**User decision already made:** use **Unsplash**, not Pexels. Do not re-propose alternatives.

**Open fork the user was about to answer (RESOLVE FIRST):**

1. **Serve mode — pick one:**
   - **(a) Self-host + credit (RECOMMENDED for this app).** Use the API only to discover;
     download originals; build the usual `p-NNN-480/960.webp`; record photographer + link
     in `CREDITS.md`. Keeps the feed offline/deterministic; **zero UI/data-model change**.
     Legal basis: the **Unsplash License** (site) allows free commercial download/use,
     attribution "appreciated, not required", and only forbids rebuilding Unsplash as a
     competing image service.
   - **(b) Hotlink + on-card attribution.** Serve `images.unsplash.com` URLs directly with
     a visible "Photo by X on Unsplash" credit. This is what the **Unsplash API display
     Guidelines** literally ask for, BUT the feed then depends on Unsplash's CDN at runtime
     and needs image-model + UI changes (`image.base` becomes an absolute URL template) and
     re-tuning of the LCP/CLS contract checks.
   - ⚠️ Real tension: the API **Guidelines** say use the returned hotlinked `photo.urls` and
     don't permanently rehost; the **License** says you may download and self-host. Route (a)
     leans on the License + a one-shot corpus build (treat the API as discovery). If the
     user wants strict API-display-rule compliance, that's route (b).

2. **Scope:** thin boards only · vs · also add skipped topics from Unsplash (Trains,
   Aviation, Dance, Weddings) · vs · replenish everything toward ~35–40.

**Key / auth:** user needs a free Unsplash Access Key → put in `.env.local` as
`UNSPLASH_ACCESS_KEY=…` (that file is gitignored; **never** commit the key). Note `node`
scripts do NOT auto-load `.env.local` — the fetcher must read it (tiny parse) or take
`--key=`.

**Endpoints/fields to map:** `GET https://api.unsplash.com/search/photos?query=makeup&per_page=30&orientation=portrait`
with header `Authorization: Client-ID <key>` (demo = 50 req/hr, plenty for a build).
Use `photo.id`, `photo.urls.raw` (+ append `&w=1080&fit=max&q=80&fm=jpg`),
`photo.user.name`/`username`, `photo.links.html`, `photo.alt_description`/`width`/`height`.

**How to build it:** copy `scripts/fetch-more-images.mjs` → `scripts/fetch-unsplash.mjs`,
swap the Commons search/download for the Unsplash calls, keep the **same** accept gate +
dHash dedupe + the **same `more.json` manifest schema** (`file,topic,title,creator,license,
source,landingUrl,width,height`) so `seed.mjs` consumes it with no change. `license` =
`"Unsplash License"`, `source` = `"Unsplash"`. Then reseed + verify (§9) + commit.

**Note:** the existing `more.json`/CREDITS are already committed (Wikimedia CC0). Mixing in
Unsplash-license images means the corpus is no longer single-license — record per-entry
license so it stays auditable.

---

## 8. Other open backlog (not started)

- **Real accounts / auth** so friends get durable, separate profiles (today it's anonymous
  localStorage `uid`). This is the biggest product gap for sharing.
- **Maker pages** ("creator pages are coming" is surfaced in the UI but not built).
- **Autos** is the thinnest legacy board (24) if you want to grow it.
- Dependency audit: `npm audit --omit=dev` reports **4 high, 0 critical** — unfixed by
  choice (no breaking upgrade forced yet). Worth a look.
- Automated Pexels/Unsplash/Openverse import pipeline (§7 is the first slice of this).

---

## 9. Verification gates (run all before declaring done)

```bash
# from the muse/ directory
npx tsc --noEmit                 # must be clean
npx next build                   # must build
# start a LOCAL file-store server (no DATABASE_URL in .env.local):
npx next start -p 3010 &
curl -s localhost:3010/api/health   # expect "mode":"file"
node scripts/contract-check.mjs --fuzz 60     # expect SUMMARY 25/25
# browser suite (Puppeteer/Chrome) against the local build:
cd scripts/.tmp/harness && BASE=http://localhost:3010 node ui-check-live.mjs   # expect 17/17
```

- The contract check `a second process writing the store cannot erase a visitor` can
  **flake once** under Windows lock contention (`LOCK_WAIT=4000ms`). A clean rerun passes —
  it is timing, not a regression.
- **Windows cleanup:** kill the server's whole process tree, not just the parent —
  `taskkill /PID <pid> /T /F` (a stale `next-server` child holding :3010 causes EADDRINUSE
  and serves stale code). Find it:
  `powershell -NoProfile "Get-NetTCPConnection -LocalPort 3010 -State Listen"`.

---

## 10. Hard constraints (do not violate)

- **No secrets in committed files.** `UNSPLASH_ACCESS_KEY`, `DATABASE_URL`, Blob tokens live
  only in `.env.local` (gitignored) or Vercel env. Never paste a token value into a commit,
  log, or this file.
- **Production deploy = push to `main`.** Get the **user's explicit approval** before each
  push/deploy; "yes" once is not standing consent for later pushes.
- **Work only inside the session workspace.** Do not touch/commit `C:/Users/rajde` home dir.
- **Keep the repo private** by default.
- **Do not hand-edit generated files** (`data/*.json`, `public/pins/*.webp`) — regenerate.
- **Don't start a duplicate dev server** (EADDRINUSE) — check :3010 first.
- Commit style: small, logical, conventional commits (`feat(feed): …`, `fix(store): …`,
  `test(…): …`, `docs: …`). Many small commits pushed promptly is the user's preference —
  but still confirm before pushing (§10).

---

## 11. Scratch files from this session (gitignored, safe to delete)

`scripts/.tmp/probe.mjs` (supply probe), `scripts/.tmp/fetch-all.log`, `scripts/.tmp/server*.log`.
`scripts/.tmp/` is entirely gitignored — none of it is in the repo.

---

## 12. Persistent memory pointers

Cross-session memory already notes: the taste-first visual platform goal; the user's
"just tell me / lead with the honest verdict" style; feasibility-before-big-moves with a
short manual-steps list; PowerShell-shaped manual steps (user pastes literally); per-project
publish workflow (private, small commits); and this project's deterministic-contract-is-the-
moat framing. Keep honoring those.
