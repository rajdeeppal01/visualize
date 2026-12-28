# How the feed actually works

This is the plain-language version. The precise rules live in [SPEC.md](../SPEC.md); the code is [lib/feed/rank.ts](../lib/feed/rank.ts).

Visualize does not ask "what will keep this person scrolling?" It asks a narrower, checkable question: **what belongs on this page for this person, right now, under the rules we promised?**

That splits into four jobs:

1. Learn what you like visually.
2. Find candidate pins.
3. Score and order them.
4. Enforce the page contract that scores are not allowed to break.

Then, separately, explain each pin when asked.

---

## 1. Learning your taste

Visualize never reads a caption to decide whether you like an image. It reads the image itself.

Every pin is converted once, at build time, into a **96-number visual fingerprint**: a coarse map of colour, brightness, contrast, and where the edges and detail sit. Two images that feel alike get fingerprints that point in a similar direction. You can think of it as a colour-and-light signature, not a description of the object.

Your taste is then a **weighted average of fingerprints you responded to**:

| Signal | Weight | Why |
|---|---|---|
| Calibration picks | 1.3 each | Deliberate, high-intent choices |
| Saves | 1.0, decaying with age | Strong but can go stale |
| Long dwell (≥ 1.2 s) | Up to 1.6, scaled by time | Interest you did not have to declare |
| Follows | Legacy | Not offered in the v1 interface; stored profiles from the legacy API still get a following term that lifts a creator's pins, not the visual vector |

Older saves fade on a 21-day half-life: after three weeks, a save counts half as much. The average is normalized so its length does not inflate the score.

The result is one taste vector plus a small **topic affinity table** — how much of your signal has landed in Interiors, Ceramics, Architecture, and so on.

**Cold start.** A new user has no vector. Visualize shows 18 calibration images, asks for at least three picks (up to twelve), and builds the vector from them. It does not follow makers behind your back: the initial signal is purely visual. Skip it and the page runs honestly unpersonalized: freshness, editor picks, and exploration, with the UI saying taste is still uncalibrated. It does not pretend a skipped calibration means anything.

## 2. Finding candidates

Before any scoring, the candidate pool is filtered:

- Hidden pins, creators, and topics are removed.
- Pins already rendered in this scroll session are removed, including their duplicate families and near-duplicates, so page two cannot repeat page one.
- In legacy Following mode (`mode=following`, API only — the interface has no follow action), only followed creators remain.
- In a topic view, only that topic remains.
- In search, only pins whose title, description, topic, creator, or style tags match every query word remain.

This pool is the entire inventory in the prototype — a few hundred pins, brute-force cosine. At production scale, this becomes an approximate-nearest-neighbour retrieval step, then the same scoring and contract on top. The shape of the pipeline does not change.

## 3. Scoring a pin

Each candidate gets a score from 0 to 1:

```
score =
  0.40 × interest slider × visual similarity to your taste
+ 0.14 × following slider × (from a maker you follow)
+ 0.02 × fresh slider × freshness (linear over the fresh band)
+ 0.10 × save rate relative to the best pin in scope
+ 0.10 × editorial quality
+ 0.12 × surprise slider × novelty
```

A few details matter more than the exact numbers:

- **Visual similarity carries the most weight.** This is a taste-first feed, not a recency feed.
- **Following is a bonus, not a filter,** for legacy profiles — followed makers get lifted, but the page still reaches outside them. New visitors cannot follow, so this term is zero for them.
- **Freshness decays across the fresh band:** seventy-two hours, widened to the newest tenth of the library's own publishing timeline when the corpus arrives slower than that. The weight is deliberately tiny — the band holds a fifth of the corpus, and at 0.07 a calibrated page took 17 of its 20 slots from that band. At 0.02 it takes 9, and the fresh floor guarantees the rest. A great pin from six months ago can still appear, just without the lift.
- **Novelty rewards topics you have not spent much signal on,** with a small deterministic jitter so the same page does not always order ties identically.
- **Seen recently?** In Discover, pins seen in the last 2 hours are removed unless you turn on "Include seen." Pins seen in the last 24 hours get their score multiplied by 0.15 rather than removed.
- **Duplicate family?** The first pin from a visual family gets a small penalty for every later sibling, so the family's best representative tends to win.

The sliders change these multipliers. They cannot change the rules in the next section.

## 4. Assembling the page contract

Sorting by score alone produces a page that is repetitive, over-concentrated, and easy to game. So Visualize assembles the page in passes:

1. **Following floor** (legacy profiles only — new visitors cannot follow, so it never applies to them). If you follow at least three makers, at least 15% of the page comes from them (3 of 20). Three makers and a two-pin cap is six slots, so on a 48-card page that floor is out of reach by arithmetic; the contract measures the ceiling and waives the floor out loud instead of failing the page.
2. **Fresh floor.** At least 10% of the page comes from the fresh band (2 of 20). If the band holds fewer candidates than the floor, the floor is waived and the contract says so.
3. **Exploration floor.** At least 8% is deliberately outside your usual topics (2 of 20).
4. **Fill by score.** The remaining slots go to the best candidates that still fit.

While filling, every candidate must pass the **caps**:

- No more than **2 pins per creator**.
- No more than **30% of the page from one topic** (6 of 20).
- No two pins from the same duplicate family, and no near-duplicates (perceptual hash within 6 bits *and* visual cosine ≥ 0.98).
- No hidden or excluded pins.

If a cap makes a floor impossible, the contract reports the shortfall instead of lying about it. On scoped views — search, a topic chip — you narrowed the page on purpose, so the concentration the caps would suppress is the thing you asked for: both caps and the floors lift there, and the page fills instead of truncating to a stub. Dedupe and reasons never lift, because a repeated visual and an unexplained pin are wrong in any view.

Finally, **MMR reordering** spreads similar images apart without changing which pins made the page. The next slot is chosen to balance a high score against low similarity to pins already placed, with an extra penalty for repeating a creator back-to-back:

```
utility = (1 − λ) × normalized score − λ × max similarity to placed pins − 0.1 × same creator already placed
```

λ rises with the diversity slider. The set stays the same; only the reading order changes.

The page then reports its own results: following % (non-zero only for legacy profiles), fresh %, exploration %, semantic-reason %, max per creator, max topic share, and duplicate count. A page passes only if duplicates are zero and, on an unscoped view, the caps, the floors the pool can actually fill, and the 60% semantic-reason minimum hold.

## 5. Explaining a pin

Every scored pin carries a provenance: calibration, following (legacy profiles only), visual match, interest, editorial, trending, fresh, exploration, or search. That provenance becomes the sentence in the pin's menu ("Visually close to *Vessels, Grey Study*", "New from Clay Season").

The grid stays image-first. Reasons and controls are **on demand**, behind the menu button on a card:

- **Why this pin** — the provenance sentence, plus a "seen before" marker where relevant.
- **More like this** — a positive signal on this pin's visual cluster.
- **Hide this pin** — removes the pin and its visual family for 30 days.
- **Hide {creator}** — removes everything from that maker for 30 days.
- **Hide this topic** — removes the topic for 30 days.

This is deliberate. A caption under every image turns discovery into reading. Hiding the explanation until asked keeps the visual surface clean without making the ranking opaque.

## 6. The feedback loop

Feedback is not just logged; it changes the next ranking:

- **Save / unsave** moves the taste vector toward or away from that fingerprint.
- **More like this** saves the pin and strengthens its cluster.
- **Less like this** weakens the cluster and removes the pin.
- **Hide pin / creator / topic** is a hard filter, not a tie-breaker. Hides persist.
- **Follow / unfollow** is legacy API-only: it changes the following term for stored profiles. The interface deliberately has no follow action — a visit stays short and finite instead of turning into a subscription loop.
- **Impressions, opens, and dwell** feed the seen model and, for long dwell, the taste vector.

Every action also writes an append-only event with the reason code that was showing. That log is the basis for the offline replay harness: change the ranker, replay real sessions, and compare contract pass rate, repeat rate, hide rate, and human relevance — instead of optimizing a single aggregate metric.

## A worked example

Suppose you calibrated on quiet ceramics and saved two low-light interiors.

1. Visualize builds a taste vector that leans toward muted palettes, soft contrast, and centred objects.
2. Candidate pool: 631 pins, minus hidden pins, minus duplicates of the 20 you already saw, minus pins seen in the last two hours.
3. A new ceramic still life scores highly on visual similarity and freshness. A loud neon poster scores low on similarity but gets a small novelty bonus, so it can still surface as one of the two exploration slots.
4. Assembly takes two fresh pins, two exploration pins, then fills by score — rejecting a third pin from the same creator and a seventh Interiors pin. (For a legacy profile that follows makers, up to three followed-maker pins would be seated first.)
5. MMR pushes two near-identical cream vases apart so they are not adjacent.
6. The contract reports 0% following (nobody is followed), 50% fresh, 10% exploration, 80% semantic reasons, zero repeats, caps respected.
7. You open a pin's menu and read: "Visually close to *Vessels, Grey Study*." You hide its creator. That maker disappears from the next page, and the contract rebalances around the gap.

## What this is not

- It is not a watch-time maximizer. There is no objective that rewards keeping you scrolling past the point of usefulness.
- It is not a black box. The visual signal is inspectable, the scoring terms are named, and every pin can state its provenance.
- It is not finished. Content breadth is limited to the curated corpus, the visual signal blends a hand-built 96-d fingerprint with offline CLIP embeddings rather than a runtime model, and cold start still depends on at least three deliberate picks. Those are known gaps, not hidden ones.
