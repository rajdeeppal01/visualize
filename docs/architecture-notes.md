# Architecture notes

## Reference systems

### Siphon (bit2swaz/siphon)

A TikTok-shaped recommendation monorepo: two-tower retrieval, multi-stage ranking, Kafka event stream, Qdrant, Redis, a simulated bot swarm, and a retraining loop gated on AUC.

**What we borrow**

- The retrieval → ranking → reranking shape. Visualize implements the same stages deterministically.
- Content embeddings as first-class item data. Production should carry one shared vector store for training and serving.
- Event taxonomy and append-only logging. Impressions and dwell are the samples that cannot be backfilled.
- Offline quality gates and A/B discipline. The gate must include contract metrics and human relevance, not only AUC.
- A bot swarm as an invariant fuzzer once the API stabilizes: synthetic sessions that hammer caps, dedupe, floors, and reason coverage.

**What we reject**

- A single watch/skip objective. It is the engagement machine Visualize exists to counter.
- Synthetic behaviour as relevance ground truth. Bots prove the plumbing, not the taste.
- Microservices and Kafka before event volume or model complexity demands them. JSON snapshots and one Next.js process are enough while the feed contract is being locked.

## Near-term architecture

1. **Keep the deterministic ranker and contract tests.** They are the product moat and the reference implementation for any future learned ranker.
2. **Add an offline replay harness.** Replay `data/events.jsonl` through candidate rankers; compare contract pass rate, hide rate, repeat rate, calibration convergence, and save-through. No production change without passing the same gate.
3. **Add a CLIP channel behind the embedding interface.** Style vector (96-d LAB/hue/luminance/edge) plus semantic vector (CLIP/DINOv2) normalised into separate fields. The ranker learns a blend weight; the contract does not change.
4. **Only then consider learned ranking.** Separate heads for save, open, dwell, hide, and fast-skip, blended under explicit guardrails.
5. **Infrastructure follows demand.** Postgres + pgvector first; Kafka and model-serving microservices only when replay volume or training cadence requires them.

## Invariants are not hyperparameters

The tuning drawer changes score weights only. Creator caps, topic caps, duplicate suppression, seen rules, and reason coverage are applied after ranking. Any future ranker must satisfy the same contract before it can serve a page.
