# Architecture & Engineering Decision Log (ADR)

Append-only log of significant architectural and domain decisions for `LOCK+`.
Status lifecycle: `proposed` -> `accepted` -> `superseded by ADR-XXXX` or `deprecated`.
Only the human engineer approves changing status to `accepted` or `superseded`.

---

## ADR-0001: Hybrid Match Overview Rating Model (`S+..F`) and Mathematical "Руинер" Detection

- **Date**: 2026-12-27
- **Status**: accepted
- **Scope**: `shared/analyzer/match-ratings.ts`, `shared/analyzer/match-overview.ts`, `server/api/match/[id].get.ts`, `app/widgets/match/`
- **Supersedes**: none

### Context

The `/match/[id]` overview state (before a hero is selected) currently shows only the 12-player roster with K/D/A and Net Worth plus an empty placeholder. Players need mathematically backed post-match insights: what decided the game, what the losing team lacked to win, individual `S+ .. F` performance grades (similar to Statlocker/Tracklock), and clear identification of who carried vs who ruined the match.

External trackers relying heavily on KDA and raw Net Worth systematically under-grade supports, tanks, and initiators. At the same time, Deadlock's `/v1/matches/{match_id}/metadata` (already loaded by `fetchNormalizedMatch`) contains rich per-player time-series, death durations, `damage_matrix` Crowd Control (`stat_type 6`), healing/barriering/mitigation, objectives, Flex Slot timings, Mid-Boss/Rejuvenator events, and `abandon_match_time_s`.

### Decision

1. **Six-Pillar Composite Impact Score (`0..100` -> `S+ .. F`)**:
   - Individual match impact MUST be evaluated across 6 duration/share-normalized pillars: `laning` (0-9m `laneDiffAt9m` with swap detection, early deaths, Guardian outcome, denies), `economy` (`netWorth/min`, permanent statue buffs, unspent gold/churn penalties), `combat` (`playerDamage/min`, `damagePerSoul`, Kill Participation), `utility` (Hard CC, teammate healing, barriering, mitigation, heal prevented), `objectives` (boss/structure damage), and `survival` (time-weighted death cost: tavern share, late deaths `>20m`, deaths `<= 45s` before enemy Mid-Boss/objectives, burst deaths, `goldDeathLoss`).
   - In Street Brawl (`gameMode === 4`), `laning` and `objectives` weights MUST redistribute across the 4 active pillars (`economy`, `combat`, `utility`, `survival`).
   - Shared lane/death/economy helpers (`detectEffectiveLane`, `interpolateSnapshotAtTime`, `resolveGuardianOutcome`, `overlapsEnemyMidBossKill`, `computeItemChurn`, `computeLobbyUnspentMedians`) MUST be reused between `match-ratings.ts` and `coaching.ts` so match overview and personal 6-axis coaching report consistent figures.
   - Pillar weights MUST adapt deterministically to hero role archetype (`CatalogHero.kit` + playstyle profile) rather than hardcoding per-hero coefficients.
2. **Hybrid Calibration & Team De-biasing**:
   - Metric standardization SHOULD blend hero-specific rank benchmarks (`0.60 * z_hero`, fetched via a single globally rank-cached Deadlock API query with 2h TTL) and within-match robust z-scores (`0.40 * z_lobby` via Median / `1.4826 * MAD`), degrading gracefully to `z_lobby` when ClickHouse benchmarks are unavailable.
   - Outcome-sensitive metrics MUST blend match-wide (`55%`) and within-team (`45%`) comparisons so top performers on the losing team can earn `A+`/`S-` (`SVP`) and low-impact players on the winning team can receive `C`/`D`.
3. **Explicit `"Руинер"` Detection & Proof Requirement**:
   - The system MUST label confirmed underperformers directly as **`"Руинер"`** (and early leavers with `abandon_match_time_s > 0` before final 60s as **`"Ливер"`**).
   - A non-leaver player MUST NOT be marked `"Руинер"` unless ALL 3 mathematical gates pass:
     1. `score <= 43` (`C` or below);
     2. delta vs own team median `<= -10` points (statistical outlier within the team, not a uniform team stomp);
     3. at least `2` independent quantitative triggers fire (tavern time / pre-objective feed, 9:00 lane collapse, near-zero combat+objective+utility impact, or severe economy anchor / death-loss feed).
   - Every `"Руинер"` badge MUST display an explicit **"Почему руинер"** list of 2-4 concrete numerical proofs, and every `S+ .. F` grade MUST expose its 6-pillar breakdown via popover.

### Alternatives Considered

- **Option A (Pure match-local math, zero external calls)**: simpler and zero ClickHouse latency, but cannot compare a hero's damage/healing against rank norms for that specific hero.
- **Option B (Recommended - Hybrid: match metadata + 1 globally rank-cached hero benchmark query)**: accurate hero-normalized ratings with negligible API overhead and full fallback resilience.
- **Option C (12 per-hero `playerPerformanceCurve` calls on overview load)**: accurate at exact match duration, but causes N+1 ClickHouse fan-out, slow TTFB, and high `429`/`503` load-shedding risk.

### Consequences

- Positive: Fair, transparent, auditable ratings across carries, tanks, and supports; mathematically defensible `"Руинер"` and `"Чего не хватило для победы"` verdicts; zero external charting libraries.
- Trade-offs / Risks: Live metric keys of `playerStatsMetrics(bucket="hero")` must be verified once during implementation (with typed `heroStats` + `gameStats` or `z_lobby` fallback); response payload of `/api/match/[id]` must remain compact (`overview` aggregates only, never raw `damageMatrix` or full 12-player snapshots).

---

## ADR-0002: Pragmatic Deadlock API Request & Caching Policy

- **Date**: 2026-12-27
- **Status**: accepted
- **Scope**: `server/utils/deadlock/`, `server/api/`
- **Supersedes**: none

### Context

Deadlock API (`api.deadlock-api.com`) shares a ClickHouse read-bytes budget and enforces a concurrency ceiling of 16 simultaneous ClickHouse requests per IP, returning `429`/`503`/`504` under load. Over-optimizing for "strictly zero extra API calls" would degrade analytical accuracy (e.g. losing hero-specific rank norms), while naive per-player fan-outs (e.g. 12 queries per match overview) risk throttling and slow page loads.

### Decision

- Features MAY issue additional Deadlock API / ClickHouse requests when they provide clear analytical value; there is NO requirement to keep extra API calls at zero.
- Server code MUST avoid unnecessary request overhead and N+1 fan-out patterns (prefer single batched or bucketed endpoints such as `bucket="hero"` or rank-wide queries cached across matches rather than per-player queries).
- All ClickHouse-backed requests MUST use `withClickhouseSlot`, bounded TTL caching (`BoundedTtlCache`), in-flight deduplication (`CancellableInFlightMap`), and graceful fallback so upstream `429`/`503`/`504` responses degrade non-critical enrichments without failing the page.

### Alternatives Considered

- **Strict zero-extra-requests policy**: eliminates all ClickHouse usage on overview routes, but sacrifices hero/rank statistical calibration.
- **Unbounded per-player fan-out**: highest granularity per player, but triggers ClickHouse load shedding (`503`/`429`) and high latency.

### Consequences

- Positive: Balanced analytical depth with predictable low latency and high cache hit ratio across matches.
- Trade-offs / Risks: Requires deliberate cache key design (rank-tier / patch-aware quantization) and partial-failure short TTL handling to avoid cache poisoning.

---

## ADR-0003: Tuned "Руинер" Thresholds and Lazy `/api/match/[id]/replay` Endpoint

- **Date**: 2026-12-27
- **Status**: proposed
- **Scope**: `shared/constants/analysis-thresholds.ts`, `shared/analyzer/match-ratings.ts`, `shared/analyzer/match-interactions.ts`, `server/api/match/[id]/replay.get.ts`, `app/widgets/match/MatchReplay*.vue`
- **Supersedes**: partially supersedes ADR-0001 (Ruiner detection gates and overview payload split)

### Context

1. Live match calibration showed that ADR-0001's initial `"Руинер"` gates (`score <= 43`, `delta <= -10`, `>= 2` triggers) missed clear underperformers on the losing team when scores compressed around `44-50`.
2. Adding an interactive match replay (`match_paths` trajectories, full purchase/sell/ability/kill event feed, and minute-by-minute 12-player snapshots) adds ~220-320 KB of JSON payload. Embedding it in `/api/match/[id]` would bloat `__NUXT_DATA__` SSR hydration even when a player is already selected (`?player=...`).

### Decision

1. **Tuned `"Руинер"` Detection Gates**:
   - Standard candidate: `score <= 48` (`C+` or below), `teamMedianDelta <= -7`, and `>= 2` independent quantitative triggers (`deadTimeSharePct >= 15%` & `>= 1.35x` team median / heavy feed / `>= 2` pre-objective deaths; `laneDiffAt9m <= -900` & `>= 1` early death; `damageSharePct < 12%` & low KP/objectives & below-median utility; or economy anchor `< 0.84x` team median / heavy death loss / excess unspent souls).
   - Losing-team outlier branch (`isLosingOutlier`): on the losing team, `score <= 50` and `teamMedianDelta <= -9` with `>= 1` verified trigger is sufficient to surface the primary underperformer with explicit numerical `ruinReasons`.
2. **Dedicated Lazy Replay Endpoint (`GET /api/match/[id]/replay`)**:
   - `MatchOverviewSummary` returned by `/api/match/[id]` MUST stay compact (aggregates, timeline, ratings, root causes only).
   - `MatchOverviewInteractions` (trajectories, replay events, player state snapshots) MUST be served from `GET /api/match/[id]/replay` (backed by the cached normalized match and a bounded 10-minute `BoundedTtlCache`) and fetched lazily on the client only when the match overview is visible (`!selectedAccountId`).

### Consequences

- Positive: Keeps SSR HTML and `/api/match/[id]` fast and compact; avoids unnecessary replay serialization when deep-linking to `?player=...`; surfaces clear losing-team underperformers with numerical proof.
- Trade-offs / Risks: Replay panel shows a brief client skeleton on initial overview load while `/api/match/[id]/replay` resolves from cached match metadata; slightly higher sensitivity on `"Руинер"` requires keeping explicit `ruinReasons` visible.
