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

---

## ADR-0004: Unified Linear-Attribution "Низкий импакт" Verdict and Cross-Analyzer Mathematical Calibration

- **Date**: 2026-12-27
- **Status**: accepted
- **Scope**: `shared/analyzer/*`, `shared/constants/analysis-thresholds.ts`, `server/utils/deadlock/analytics.ts`, `app/utils/formatters.ts`, `app/widgets/match/`
- **Supersedes**: partially supersedes ADR-0001 and ADR-0003 (replaces `"Руинер"` UI copy and binary trigger rules with unified linear-attribution `"Низкий импакт"` detection)

### Context

Live match audits (e.g., match `159454621`) and a full mathematical review across `shared/analyzer/` exposed structural defects in the dual-model verdict system and supporting statistical estimators:
1. **Inverted outlier gate (`match-ratings.ts`)**: checking `isStandardCandidate` before `isLosingOutlier` assigned `minNeeded = 2` instead of `1` to severe losing-team outliers (e.g., `score = 32, delta = -13`), missing the worst performer while flagging borderline `C-` (`38, delta = -7`) players on weak secondary triggers (`-1 952` gold death loss, `2` pre-objective deaths, or printing `"56% KP"` as a negative reason).
2. **Harsh non-analytical UI label**: `"Руинер"` / `"Почему руинер:"` clashed with the professional coaching tone of `LOCK+`.
3. **Upstream & cross-module statistical biases**: unclipped post-match `deathDurationS` inflated tavern time; one-sided `preObjPenalty` biased `survival` mean z-scores downward (`meanZ = -0.45`); `analytics.ts` fabricated `matches = 120` and fell back to `player_healing_per_min` (self-heal) for `teammateHealingPerMin`; `ranks.ts` linearly averaged non-contiguous base-6/base-10 badges; `candidate-pool.ts` and `coaching.ts` subtracted `wilsonLowerBound` across unequal sample sizes; `optimizer.ts` risked `0 / -0 = NaN` in NPMI and over-stated single-item shred (`36/26 > 1`); `matchup-bayes.ts` linearly blended LCBs instead of point estimates and violated monotonicity on partial enemy coverage.

### Decision

1. **Professional UI Terminology (Backward-Compatible API Contract)**:
   - User-facing labels MUST display **`"Низкий импакт"`** (badge), **`"Ключевые просадки:"`** (reason list heading), **`"Просадка: ..."`** (roster inline summary), and **`"Критических просадок нет"`** (empty-state badge), while preserving **`"Ливнул MM:SS"`** for primary leavers.
   - Internal DTO and type identifiers (`PlayerVerdictTag = 'ruiner'`, `isRuiner`, `ruinReasons`, `ruinerAccountIds`) SHOULD remain unchanged to avoid breaking API/DTO contracts.
2. **Unified Two-Axis Robust Gate & Linear-Attribution Evidence (`match-ratings.ts`)**:
   - Non-leaver `"Низкий импакт"` verdicts MUST be derived from the same weighted 6-pillar model as the rating (`score` and exact linear pillar contributions `deltaPts = 16 * w_k * z_k / compScale`), replacing the disconnected binary `RUINER_*` trigger rules.
   - Qualification gates:
     - Losing team: `score <= 40` (`Z <= -1.0`) AND unrounded `score - teamMedian <= -10` AND confirmed pillar deficit (`worstPillarPts <= -3.5`, `sumNegativePillarPts <= -10`).
     - Winning team: `score <= 34` AND `score - teamMedian <= -14` AND confirmed pillar deficit.
     - Cardinality control: at most `2` non-leavers per team; the 2nd candidate MUST additionally satisfy `score <= 34` AND `score - teamMedian <= -14`.
   - `ruinReasons` MUST list the top 2-3 negative weighted pillars with exact point impact (`-X.X б.`) and include ONLY sub-metrics whose own z-score is negative (`< -0.5`), eliminating contradictory text.
   - `buildRatingFactors` MUST rank positive/negative factors by weighted point impact (`deltaPts`) rather than unweighted `z`.
3. **Cross-Analyzer Mathematical Invariants**:
   - Post-match respawn timers MUST be clipped to `Math.max(0, match.durationS - gameTimeS)` across ratings, overview, and coaching.
   - Hero benchmarks MUST NOT fabricate sample counts or fall back `teammateHealingPerMin` to self-inclusive `player_healing_per_min`; `computeBlendedZ` MUST normalize blended variance (`RATING_BLEND_VAR_SCALE`).
   - `computeMedianBadge` MUST operate in contiguous base-6 ordinal space (`0..65`).
   - Small-sample lift estimators (`candidate-pool.ts`, `matchup-bayes.ts`, `coaching.ts`) MUST use Empirical Bayes point shrinkage or two-proportion z-tests instead of subtracting Wilson lower bounds across unequal sample sizes.

### Alternatives Considered

- **Option A (Leave-One-Out Team Mean `LOO-mean` + linear deficit index `0.55*(56-S) + 0.45*(looMean-S)`)**: rejected after stress-testing showed 0% breakdown point (two smurf teammates `[40, 41, 41, 42, 90, 95]` caused false positives), whereas `teamMedian` has ~50% breakdown point and separates true outliers cleanly.
- **Option B (Recommended - Two-axis `score` + `teamMedian` gate with linear `deltaPts` attribution)**: immune to both uniform stomps and 1-2 smurf teammates, zero contradictions between rating and reasons, and requires no arbitrary cross-axis linear weights.

### Consequences

- Positive: Ratings, factors, and `"Низкий импакт"` cards are mathematically self-consistent; eliminates toxic labeling, false-positive `C-` flags, `NaN`/clamp edge cases, and small-sample Wilson bias across the analyzer pipeline.
- Trade-offs / Risks: Slightly stricter flagging on borderline `C-` matches by design; requires updating unit tests whenever statistical thresholds are recalibrated.

---

## ADR-0005: Pure Client-Side SPA Architecture (Per-User Deadlock API Quota)

- **Date**: 2026-12-27
- **Status**: accepted
- **Scope**: `nuxt.config.ts`, `app/services/deadlock/`, `app/pages/match/[id]/index.vue`, `app/composables/`, `server/` (removed)
- **Supersedes**: partially supersedes ADR-0002 (server-side proxy scope) and ADR-0003 (lazy `/api/match/[id]/replay` HTTP endpoint)

### Context

Deadlock API (`https://api.deadlock-api.com`) enforces ClickHouse read-bytes and concurrency rate limits per client IP (`ratelimit-limit`, `ratelimit-period`, `503`/`429` load shedding). Proxying all traffic through a single Nitro backend server causes all users to share one server IP quota. Live verification confirmed that `https://api.deadlock-api.com` serves all required endpoints (`/v1/assets/*`, `/v1/matches/{id}/metadata`, `/v1/players/steam`, `/v1/analytics/*`, `/v1/patches/big-days`) with open CORS (`Access-Control-Allow-Origin: *`, `Access-Control-Expose-Headers: *`) and strong Cloudflare + HTTP caching (`max-age=3600` on assets/analytics, `max-age=604800` on match metadata). Furthermore, `deadlock_api_client` is pure ESM without Node builtins, and `shared/analyzer/*` is completely framework- and server-agnostic.

### Decision

1. **Nuxt 4 Static SPA (`ssr: false` + `pnpm generate`)**:
   - The application MUST run as a pure client-side SPA with `ssr: false` in `nuxt.config.ts`, deployable as static files (`.output/public`) without any Nitro backend runtime.
   - The `server/` layer (`server/api/**`, `server/plugins/**`, `server/utils/**`) MUST be removed.
2. **Direct Browser Deadlock API Client (`app/services/deadlock/`)**:
   - All Deadlock API requests MUST execute directly from the user's browser via `app/services/deadlock/*` (`api.ts`, `catalog.ts`, `match.ts`, `analytics.ts`, `orchestrator.ts`, `cache.ts`, `concurrency.ts`) so each user consumes their own IP quota.
   - Client builds MUST NOT bundle secret server API keys (`deadlockApiKey` removed); GET requests MUST use CORS-safelisted headers (`Accept: application/json` only) to avoid `OPTIONS` preflight latency.
   - Client ClickHouse queries MUST preserve bounded concurrency (`withClickhouseSlot` with direct slot handoff), in-flight deduplication (`CancellableInFlightMap` with synchronous post-abort eviction), overload-aware retry-storm protection (no window/rank widening on `429`/`503`/`504`), and short `90s` partial-failure TTL cooldowns across catalog, match, analytics, and analysis caches.
3. **Local Replay & Overview Computation**:
   - Because `NormalizedMatch` and `DeadlockCatalog` remain cached in browser memory, `loadMatchReplay` MUST compute `buildMatchOverviewInteractions` locally without a separate `/api/match/[id]/replay` HTTP round-trip, and switching between overview and any of the 12 players reuses the cached match and catalog immediately.

### Alternatives Considered

- **Option A (Selected - Nuxt 4 `ssr: false` + `nuxt generate`)**: preserves existing Nuxt 4 routing, auto-imports, SCSS/ITCSS setup, and test/lint tooling while outputting 100% static client files with minimal regression risk.
- **Option B (Option A + Web Worker)**: moves `shared/analyzer/*` off the main thread, but adds worker RPC and cancellation complexity before main-thread profiling proves a bottleneck; can be layered on later cleanly.
- **Option C (Plain Vite + Vue Router 5, removing Nuxt)**: removes Nuxt from build tooling, but requires rewriting ~45 Vue files and composables with high regression risk and no extra quota benefit.

### Consequences

- Positive: Every user gets an independent Deadlock API / ClickHouse IP quota; zero backend hosting cost; instant local replay and player switching from in-memory cached match/catalog; browser HTTP cache automatically persists catalog and match responses across reloads.
- Trade-offs / Risks: No SSR HTML / dynamic social crawler meta tags for `/match/[id]`; strict adblockers or corporate firewalls blocking `api.deadlock-api.com` will affect direct browser fetches (mitigated with clear error messages); initial match load downloads match metadata JSON directly to the browser.

---

## ADR-0006: Dual-Theme Tactile Graphic Novel & 1949 Broadsheet Design System ("The Cursed Apple Chronicle & Grimoire")

- **Date**: 2026-12-28
- **Status**: proposed
- **Scope**: `nuxt.config.ts`, `app/composables/useTheme.ts`, `app/assets/scss/*`, `app/layouts/default.vue`, `app/components/**`, `app/pages/**`, `app/widgets/**`, `docs/design-system.md`
- **Supersedes**: none

### Context

Previous `LOCK+` styling relied on generic dark SaaS cards (`1px` translucent borders, `14%` pastel fills, circular avatars, and competing accent colors across a single screen), lacked a light reading mode, and carried four UI/A11y audit findings (`UiPopover` focus escape on `Tab` and top-edge clipping, `UiSelect` self-referencing `aria-labelledby`, `MatchTimelineChart` event-marker pointer dead zones, and `MatchReplayPanel` right-column min-height collapse).

### Decision

1. **Dual-Theme Single-DOM Token Architecture (`noir` + `broadsheet`)**:
   - The UI MUST support two editions via `<html data-theme="noir | broadsheet">` (`noir` default) sharing identical DOM, layout dimensions, `2px` ink contours, hard stepped shadows (`2px..6px`), and typography, switching strictly through CSS Custom Properties in `app/assets/scss/_tokens.scss` and `app/composables/useTheme.ts` (without Pinia).
   - A synchronous pre-paint inline script in `nuxt.config.ts` (`app.head.script`, `tagPosition: 'head'`) MUST initialize `dataset.theme` and `meta[name="theme-color"]` from `localStorage` before `<body>` renders to guarantee Zero-FOUC.
2. **Color Discipline (`75 / 20 / 5`) & Dark Art Wells**:
   - Monochrome ink/paper base MUST account for ~75% of surfaces and tags; scene-specific color MUST stay isolated (Amber vs Sapphire duotone on Match Overview; Curiosity Shop Weapon/Vitality/Spirit hoods and gauges on Player Detail); solid wax/ink stamps (`UiBadge variant="stamp"`) MUST be reserved for focal verdicts and primary CTAs.
   - Item artwork, rank medallions, hero portraits, and tactical maps (`MatchReplayMap`, `CoachingDeathMap`) MUST render inside `--color-art-well: #12100d` in both themes so game assets maintain consistent legibility.
3. **Zero-CLS Geometry & Audit Fixes**:
   - All media containers, SVG charts (`aspect-ratio`), skeletons (`overview` / `workspace` / `replay`), out-of-bounds comic captions (`--space-caption-clearance`), and hero dossier cutouts MUST reserve fixed geometry so theme toggles, hovers, lazy replay loads, and player/rank switches cause zero layout shift.
   - Close all four UI/A11y audit defects in `UiPopover.vue` (`Tab` focus return + `maxHeight` clamping), `UiSelect.vue` (`aria-labelledby` / `aria-label`), `MatchTimelineChart.vue` (`pointer-events: none` on event markers), and `MatchReplayPanel.vue` (`min-height: 440px` safeguard on `bp-lg`).

### Alternatives Considered

- **Option A (Dark-only polish)**: smaller diff, but leaves users without a high-contrast daytime reading mode and does not enforce true semantic token discipline across surfaces.
- **Option B (Recommended - Dual-Theme Tactile Graphic Novel + Broadsheet via CSS tokens)**: delivers strong Deadlock world identity, exposes contrast bugs immediately across two polarities, preserves 100% of `shared/analyzer/*` and `app/services/deadlock/*`, and adds zero runtime dependencies.

### Consequences

- Positive: Distinctive, accessible, WCAG 2.2 AA-compliant dual-theme UI with Zero-FOUC, Zero-CLS geometry, Curiosity Shop artifact cards, 3-act match chronicle, and engraved SVG charts.
- Trade-offs / Risks: Any future component MUST consume semantic tokens (`--color-*-text`, `--color-art-well`, `--border-ink`) instead of raw colors or light-mode-hostile translucent fills so neither `noir` nor `broadsheet` regresses.


---

## ADR-0007: Unified Typography System, Border Simplification, Match Overview Consolidation, and Analytical Copy Standards

- **Date**: 2026-12-29
- **Status**: accepted
- **Scope**: `app/assets/scss/_tokens.scss`, `app/assets/scss/_mixins.scss`, `app/components/ui/*`, `app/components/TeamLogo.vue`, `app/layouts/default.vue`, `app/pages/index.vue`, `app/pages/match/[id]/index.vue`, `app/widgets/{match,coaching,build,threats}/*`
- **Supersedes**: partially supersedes ADR-0006 (replaces uppercase display headings/badges/tabs, `4px double` rules, and the 3-act Match Overview storyboard with a unified typography scale, subtle dividers, and consolidated overview)

### Context

Visual and code audits across `/match/[id]` (overview and player dossier) and the design system revealed recurring usability, layout, and consistency issues:
1. **Inconsistent typography and uppercase scatter**: 74% of `font-size` declarations clustered at `12-13px`, condensed `Oswald` (`--font-display`) was used at `12-14px` for hero/item names and card titles, and 34 scattered `text-transform: uppercase` rules produced mismatched casing side by side (e.g., `ПОБЕДА` vs `Поражение`, uppercase tabs vs sentence-case segmented controls, uppercase hero names in roster vs sentence-case in replay).
2. **Dossier rail and asset defects**: `.workspace__rail` with `max-height` + `overflow-y: auto` created an unwanted internal scrollbar and crushed `<UiButton>` (`flex-shrink: 1`); dossier status badges stacked vertically in a narrow column; `teamsapphire.webp` (Archmother) carried `184px` left and `89px` vertical transparent margins in its `2735x870` source canvas compared to tight-cropped `teamamber.webp` (Hidden King); `4px double` borders remained in 10 places after being removed from the header and footer.
3. **Overloaded Match Overview & theatrical copy**: `/match/[id]` spanned 5 sections (~5000px) with 3-4 repetitions of the 12-player list, an unbalanced 3-act grid leaving a ~420px empty gap on the first screen, 5 repetitive jump-to-chart CTAs, mixed Russian/English panel captions (`MATCH REPLAY`, `SCOREBOARD`), theatrical copy (`Ритуал линий`, `Гравюра`, `Ведомость`, `Архивное досье`, `6 осей`, `Засечки`), 15 hardcoded hex values in `MatchReplayMap.vue`, a specificity bug misaligning `MatchReplayTabs` table headers, and an unclipped `.replay-right-col__inner` extending page scrollHeight 68px past the footer.

### Decision

1. **Unified Typography System & Case Discipline**:
   - Font roles MUST stay separated: `--font-display` (`Oswald`) ONLY for `h1`/`h2` titles and focal numeric KPIs (`99/99`, `85/100`, `S+`); `--font-sans` (`IBM Plex Sans`) for all controls, card titles, hero/item names, badges, and body text; `--font-mono` (`IBM Plex Mono` + `tabular-nums`) for numbers, timings, and micro-eyebrows.
   - `text-transform: uppercase` MUST be restricted to micro-captions (`@mixin caption-plate`), eyebrows (`@mixin eyebrow-label`), SVG chart phase labels, item category hood bars, and the faction logotype fallback (plus natural acronyms like `MVP`, `SVP`, `S+`, `K/D/A`, `LOCK+`). All `h1`/`h2`, card titles, buttons, tabs, badges, hero names, and item names MUST use Sentence case.
   - Components SHOULD reuse `@mixin type-page-title`, `@mixin type-section-title`, and `@mixin type-card-title` from `_mixins.scss` and semantic `--text-*` tokens (no hardcoded `px` font sizes).
2. **Borders, Layout & Asset Hygiene**:
   - `4px double` dividers MUST NOT be used; internal section dividers MUST use `1px solid var(--color-border-subtle)`. Nested blocks inside narrow cards (such as `MatchHeroDossier`) SHOULD rely on `--color-bg-inset` surface contrast rather than stacked full-box borders.
   - `UiButton` MUST set `flex-shrink: 0`. `.workspace__rail` MUST NOT introduce an internal scrollport. Dossier status badges MUST render in a full-width horizontal row below hero identity.
   - `TeamLogo.vue` MUST compensate for `teamsapphire.webp` transparent margins via CSS mask geometry (`aspect-ratio: 2387 / 692`, `mask-size: 114.58% 125.72%`, `mask-position: 52.87% 50%`) so alignment survives `pnpm assets:sync` and CDN fallback.
   - Truncated single-line roster/scoreboard text (e.g., `.match-roster-player__ruin-note`, persona names) MUST keep `@include truncate` for uniform row height AND provide full text on hover via `:title`.
   - `.replay-right-col__inner` MUST clip overflow (`overflow: hidden`) on `bp-lg` so inner scroll areas never extend document scrollHeight past the footer. `MatchReplayMap.vue` MUST consume semantic color tokens from `_tokens.scss`.
3. **Match Overview Consolidation & Dossier Tab Order**:
   - Match Overview (`/match/[id]`) MUST present 4 cohesive `UiPanel` sections: (1) unified `Состав и оценки матча` with `Команды | Таблица` switch (`MatchRoster` + `MatchScoreboard`), (2) `Итоги и ключевые факторы` (`MatchVerdictPanel` with equal-height `MVP / SVP / Низкий импакт` row above `Ключевые факторы` and `Сравнение команд` + `Лайнинг (0-9 мин)`), (3) `Перевес по душам` (`MatchTimelineChart` with clickable team-colored event chips), and (4) `Реплей и хронология событий` (`MatchReplayPanel` with `6 | 6` hero-name strip and right-aligned sticky stats headers).
   - Jump-to-chart CTAs in `MatchVerdictPanel` MUST render only for causes anchored to a real time window (`turning_point`, `laning`, `mid_boss`).
   - Dossier analysis tabs MUST be ordered: `Коучинг` (default when available) -> `Угрозы и враги` -> `Билд и закупка`.
4. **Analytical Copy Standards**:
   - All panel captions and headings MUST use consistent, concise Russian analytical terminology (no mixed English captions like `MATCH REPLAY` / `SCOREBOARD`, no theatrical labels like `Хроника в 3 актах`, `Ритуал линий`, `Вердикт патрона`, `Гравюра`, `Фигуранты дела`, `Ведомость`, `Архивное досье`, no `"6 осей"` / `"ОСЬ I..V"` coaching jargon, and `"Пороги"` instead of `"Засечки"`).

### Alternatives Considered

- **Option A (Keep uppercase on `h1`/`h2` panel titles)**: preserves a poster-like header tone, but keeps visual tension between display uppercase headers and sentence-case UI controls/cards.
- **Option B (Selected - Sentence case everywhere except micro-captions/eyebrows)**: creates one unambiguous typographic rule across all pages, primitives, and widgets, reducing visual noise and improving Cyrillic readability.

### Consequences

- Positive: Consistent typography and casing across the entire app, immediate hero selection on the first screen of Match Overview, eliminated layout/scroll/alignment bugs, and cleaner analytical tone.
- Trade-offs / Risks: New UI components and widgets MUST follow the semantic type mixins and casing rules rather than introducing ad-hoc `Oswald` or `text-transform: uppercase` rules.


---

## ADR-0008: Event/Broker Item Isolation, Causal Analytics Calibration, and Progressive-Disclosure Coaching UX

- **Date**: 2026-12-31
- **Status**: proposed
- **Scope**: `app/services/deadlock/*`, `shared/analyzer/*`, `shared/types/deadlock.ts`, `shared/utils/math.ts`, `app/widgets/{match,coaching,threats,build}/*`, `app/pages/match/[id]/index.vue`
- **Supersedes**: partially supersedes ADR-0004 (refines `match-ratings.ts` role/utility/abandon calibration, `matchup-bayes.ts` baseline confounding, and `optimizer.ts` synergy/combat physics)

### Context

A comprehensive mathematical, Deadlock-mechanics, API, and UX audit (`docs/ai/audits/2026-12-31-math-and-deadlock-mechanics-audit.md`) identified four systemic defect classes degrading analytical accuracy and advice usefulness:
1. **Holiday / Broker / Disabled / Street Brawl Item Contamination**: ~67 free Christmas Broker items (4 dedicated slots, 0 real souls, randomized penalties), Broker-corrupted items (`1 << 23` dual-row entries), `disabled: true` upgrades, and Street Brawl Tier-5 (`cost: 9999`) items flow through `catalog.ts` without canonical eligibility classification, inflating 9-12 slot caps, optimizer budgets, `investments`, `itemChurn`, and generating false late-buy/replay alerts. In Street Brawl (`gameMode === 4`), ClickHouse queries also passed unsupported `minAverageBadge` filters and time-based `resolveFlowMaxColumn` cutoffs that discarded rounds 2-5.
2. **Statistical & Combat-Physics Biases**: `matchup-bayes.ts` subtracted overall item WR `p0` instead of hero-vs-enemy base WR (Simpson's paradox penalizing real counter-items against tough matchups) and used `Math.hypot` on correlated subset/superset state-WPA estimates (underestimating SE while discarding native `ItemWpaStats.standard_error`); `optimizer.ts` centered pair synergy on `0.5` instead of hero WR, clamped negative resists to `0`, and modeled Armor Piercing Rounds as flat shred; `threat-profile.ts` used post-mitigation outgoing damage (underweighting armored targets in shred scoring); `match-ratings.ts` lacked `spiritShare`/`mystic` carry detection, sub-pillar variance normalization in `utility`, split-pusher KP protection, and leaver/AFK exclusion; `coaching.ts` compared hero-only `HeroHitRate` to all-target `accuracy`, applied one-sided low-rank filters, decoupled `scaleEndBenchToDuration` numerator/denominator, broke `resolveRecommendedUnlockOrder` with `Set.size === 4`, and paid 2x ClickHouse read cost for unused `includeBuffMetrics`.
3. **Repetitive Builds & Generic Advice**: Triple popularity compounding (`corePrior`, `viability`, `synergy`), an 8-slot global counter pool cap across 8 threat categories, a hard 4-Vitality cap, and disconnects between `threat-profile.ts` and `candidate-pool.ts` suppressed situational counter-items. Several coaching templates restated raw numbers instead of citing actual killers, abilities, timestamps, sold items, or upgrade targets.
4. **Cognitive Overload & Hidden Personalization**: Two competing 6-pillar scorecards (`56/99` in `MatchHeroDossier` vs `68-74/100` in `CoachingOverview`), up to 28 cards/popovers on `Билд и закупка` (with 4 duplicated "Missed" cards), verbatim cross-tab duplication between `Коучинг` and `Угрозы и враги`, and unrendered `habitContext` / `impactLabel` metadata reduced clarity.

### Decision

1. **Canonical Item Eligibility & Event/Broker/Brawl Isolation**:
   - `CatalogItem` MUST capture `disabled`, `isEventItem` (holiday/Broker/special non-standard items), `isHeroRestricted`, and `corruptedInfo` (with `disabled_shop_filters` subtracted from `shopFilters`).
   - All slot-budget, optimizer, investment, churn, and build-efficiency modules MUST share a single `isStandardShopItem(item, maxAllowedTier)` predicate (`shopable && !disabled && !isEventItem && !isHeroRestricted && cost > 0 && tier <= maxAllowedTier`).
   - Broker-corrupted items MUST preserve original first-buy timestamps (`actualBuyTimeMap`) for build evaluation and late-buy timing checks, expose `isCorrupted` cleanly, and suppress duplicate sell/rebuy events in replay timelines and `soldMidGameTags`.
   - Street Brawl (`gameMode === 4`) MUST omit `minAverageBadge`/`maxAverageBadge` from ClickHouse requests, preserve all round columns (`maxColumn = 4`) in `itemFlowStats`, isolate Tier-5 (`9999`) draft items from Normal soul budgets/investments, disable Normal-only laning/4.8k/800-soul-bridge logic, and down-weight `economy` in match ratings.
2. **Causal & Physically Faithful Analytics Math**:
   - Matchup lift MUST use difference-in-differences against enemy-specific baseline WR (derived from `heroCountersStats` or bucket baseline) rather than raw `p0`.
   - State-conditioned WPA MUST use native `ItemWpaStats.standard_error` with correlation-aware SE blending (`sqrt(a^2 * se_s^2 + (1 - a^2) * se_o^2)`) and exclude near-even buckets (`40`/`50`) from extreme behind/ahead pooling.
   - Pair synergy MUST compute excess winrate in log-odds space centered on hero baseline WR `p_H`.
   - Combat physics MUST compute outgoing damage and enemy resist weights from pre-mitigation damage (`statType 0 + 3`), retain signed negative resists/HP in `item-stats.ts`, model Armor Piercing Rounds via positive-resist ignore (`0%` gain at `0%` resist), and auto-detect Vitality investment units (`%` vs flat HP).
   - Match ratings & coaching MUST normalize sub-pillar variance, classify `mystic` / `spiritShare` carries properly, protect split-pushers, restrict primary `'leaver'` to the initial abandon (`<= 5s` tolerance) while excluding leavers from lobby/team medians and guarding AFKs, fix mutual lane swaps via early trajectory/bipartite matching, compare `accuracy` against all-target hit rate (`HeroHitRate` only against `hero_accuracy`), bound coaching rank benchmarks with `maxAverageBadge`, fix `scaleEndBenchToDuration` and `resolveRecommendedUnlockOrder`, use leverage-weighted `turningPoint`, and disable unused 2x-cost `includeBuffMetrics`.
3. **Counter-Aware Optimization & Concrete Coaching**:
   - `candidate-pool.ts` and `threat-profile.ts` MUST share unified threat intensities and reserve per-threat counter slots so situational counters are not starved by popular armor; `optimizer.ts` SHOULD relax early-step `underSpend` bias, allow adaptive Vitality slots under multi-threat pressure, and apply targeted 2-Opt swaps.
   - `purchase-order.ts` MUST account for 50% temp-item sell refunds, 9->12 Flex Slot progression, 4-active limits, urgent T2 lane counters, and shared-component siblings.
   - Coaching & build advice MUST surface `habitContext` ("Системно" vs "Разовый сбой") and `impactLabel`, cite concrete killers/abilities/timestamps/sold items/upgrade targets, and ingest `gold_sources >= 13` (item/holiday/ability gold).
4. **Progressive-Disclosure UX Without Information Loss**:
   - `/match/[id]` player dossier MUST eliminate dual conflicting 6-pillar scorecards (`56/99` vs `68/100`), auto-expand weak/action-linked coaching sections while collapsing healthy (`>= 75/100`) sections to 1-line summaries, deduplicate `ThreatInsights` against `coaching.topActions` (counting only actionable `severity !== 'low'` alerts in the tab badge), remove duplicated "Missed" `BuildItemCard`s in `BuildComparison`, separate qualitative `:note` from quantitative footer metrics, and display Holiday/Broker/Corrupted items in an isolated compact shelf.

### Alternatives Considered

- **Option A (Minimal holiday hotfix only)**: filter out holiday item IDs in `catalog.ts` and stop. Fast, but leaves Simpson's paradox in matchups, broken Street Brawl analytics, rating/coaching miscalibrations, and UX overload unresolved.
- **Option B (Selected - Phased P0 -> P1 -> P2 -> P3 overhaul)**: isolates holiday/Broker/Street Brawl breakage immediately in P0, fixes statistical/physics models in P1, improves build diversity and coaching specificity in P2, and declutters UX in P3 with full Vitest regression coverage at every stage.

### Consequences

- Positive: Accurate, resilient analytics across Normal, Street Brawl, and seasonal/Broker events; fair ratings across all hero roles; diverse counter-aware builds; personalized, non-repetitive coaching with lower cognitive load; ~50% lower ClickHouse cost on `playerStatsMetrics`.
- Trade-offs / Risks: Touching core scoring formulas requires recalibrating and expanding unit tests across `tests/analyzer/` and `tests/utils/`; adding `heroCountersStats` adds 1 globally cached per-rank/patch ClickHouse query (guarded by `withClickhouseSlot`, TTL cache, and graceful fallback to bucket-weighted baseline).


---

## ADR-0009: Unified Match & Player Search with Autocomplete, Brief Player Profile Route (`/player/[id]`), and Focused Rank Display

- **Date**: 2026-12-31
- **Status**: proposed
- **Scope**: `shared/types/deadlock.ts`, `shared/analyzer/ranks.ts`, `shared/analyzer/player-summary.ts`, `shared/utils/search-query.ts`, `app/services/deadlock/{api,match,orchestrator,player}.ts`, `app/composables/useRecentPlayers.ts`, `app/components/RankBadge.vue`, `app/components/ui/{Input,State}.vue`, `app/pages/{index,match/[id]/index,player/[id]/index}.vue`, `app/widgets/{match,player}/*`
- **Supersedes**: none

### Context

`LOCK+` previously supported lookup only by numeric Match ID, exposed only a single overall match average rank in the `/match/[id]` header, and dropped per-player ranks from `MatchRosterPlayer` and `MatchBuildAnalysis.player`. Players need one unified search bar for Match IDs, Steam nicknames, SteamID3/SteamID64, and Steam profile URLs with live autocomplete and recent player history, a concise player profile card with rank and paginated match history, and clean rank visibility inside `/match/[id]`.

### Decision

1. **Unified Single-Input Search with WAI-ARIA Combobox Autocomplete & Recent History**:
   - `MatchSearchForm.vue` MUST use a single unified input (no mode toggle) accepting Match IDs, Steam nicknames, SteamID3/SteamID64, and `steamcommunity.com/profiles/...` URLs.
   - Live autocomplete (`250ms` debounce, `AbortController`, `BoundedTtlCache`, `CancellableInFlightMap`) MUST show an explicit `"Открыть матч #ID"` action above player candidates when a 5-14 digit numeric ID is entered, resolving ambiguity between Match IDs and SteamID3 without an extra toggle.
   - Search and autocomplete MUST call non-ClickHouse `SteamApi.steamSearch` (with automatic `minMatchesPlayedLast30d: 0` fallback) and `SteamApi.steam`, without attaching miniature rank badges in search rows or recent player chips.
   - Recently searched/opened players MUST persist in a sanitized cookie (`useRecentPlayers`, max 5 entries) alongside `useRecentMatches`.
2. **Concise Player Card Route (`/player/[id]`) with 20-Game Performance Rating, Recent Teammates, and URL-Synced Paginated History**:
   - Selecting a player navigates to `/player/[id]`, displaying `PlayerProfileCard.vue` (avatar, Steam link, prominent `RankBadge` seal without raw Valve server cluster names like `DPKT-STOCKHOLM`, 3 KPI `UiStat` cards, and clickable top heroes), a 2-column insights row (`PlayerPerformanceCard.vue` + `PlayerTeammatesCard.vue`), and `PlayerRecentMatches.vue`.
   - `PlayerPerformanceCard.vue` evaluates the player's last `<= 20` non-Brawl matches via `shared/analyzer/player-performance.ts`, reusing `fetchHeroRoleBenchmarks` (globally 2h-cached) and a single `minMatchId`-scoped `playerHeroStats` call across 4 hero-calibrated pillars (`economy`, `combat`, `objectives`, `survival`) plus Empirical-Bayes smoothed WR and Valve Top-3 MVP rate mapped onto the same `1..99` / `S+..F` scale as `match-ratings.ts` (degrading cleanly to form-only stats when benchmarks are unavailable).
   - `PlayerTeammatesCard.vue` displays top frequent teammates from `PlayersApi.mateStats` (90-day window, `minMatchesPlayed: 2`, with all-time fallback and batched `SteamApi.steam` profile lookup) linking directly to each teammate's `/player/[id]` card.
   - `PlayerRecentMatches.vue` MUST provide instant client-side mode (`UiSegmented`) and hero (`UiSelect`) filtering plus URL-synced pagination (`15` matches/page, `?mode=...&hero=...&page=...`), keeping rows clean without per-row miniature lobby rank badges or extra `bulkMetadata` ClickHouse queries.
3. **Unified `RankBadge` & Match Rank Enrichments**:
   - All rank displays across the app MUST reuse `app/components/RankBadge.vue` (`inline` / `tag` / `seal`, `xs..lg`) backed by local `/game-assets/ranks/` WebP assets inside `--color-art-well`.
   - `fetchNormalizedMatch` MUST enrich the 12 match players in parallel with `PlayersApi.rankBatch` (non-ClickHouse) alongside `SteamApi.steam`, exposing per-player ranks (`rankSource: 'match' | 'current'`), per-team median ranks (`teamRanks`), and lobby rank spread (`rankRange`) inside `/match/[id]` without altering `match.averageBadge` analytics calibration.

### Alternatives Considered

- **Option A (Explicit `Матч | Игрок` segmented toggle + ranks in search and match history rows)**: rejected after UI review because switching modes adds friction and miniature rank badges in search/history rows create visual clutter.
- **Option B (Selected - Unified single-input search + clean `/player/[id]` card + focused ranks on player card & inside `/match/[id]`)**: zero ClickHouse reads during search and pagination, cleaner scannable rows, and clear rank hierarchy.

### Consequences

- Positive: Single frictionless search input for matches and players, zero extra `rankBatch`/`bulkMetadata` requests during search and history browsing, prominent readable rank on `/player/[id]`, and full lobby/team/player rank visibility inside `/match/[id]`.
- Trade-offs / Risks: Static SPA hosting requires the same SPA fallback for `/player/[id]` as `/match/[id]`; unranked/private accounts degrade gracefully to `Obscurus` ("Без ранга") and empty history states.


---

## ADR-0010: `@nuxtjs/i18n` Architecture, Domain-Split Locale Dictionaries, and Russian `Intl` Date Formatting

- **Date**: 2027-01-01
- **Status**: proposed
- **Scope**: `nuxt.config.ts`, `i18n/`, `app/plugins/i18n-bridge.ts`, `app/utils/i18n.ts`, `app/utils/formatters.ts`, `app/utils/chart-axes.ts`, `app/pages/**`, `app/layouts/**`, `app/components/**`, `app/widgets/**`, `app/services/deadlock/**`, `app/composables/**`, `app/app.vue`, `app/error.vue`
- **Supersedes**: none

### Context

User-facing copy (~604 lines across `app/` and ~476 lines across `shared/analyzer/`) was hardcoded inline across Vue templates, composables, formatters, and API error handlers. Date formatting in `formatMatchDateTime` used a non-standard `DD/MM/YY HH:mm` slash format (`05/01/26 04:07`) instead of Russian `DD.MM.YYYY, HH:mm`, numbers used ~90 scattered `.toLocaleString('ru-RU')` calls, and `extractApiError` relied unconditionally on a Cyrillic regex.

### Decision

1. **`@nuxtjs/i18n` (`strategy: 'no_prefix'`) as the Canonical Localization Layer**:
   - Configure `@nuxtjs/i18n` in `nuxt.config.ts` with `defaultLocale: 'ru'`, `strategy: 'no_prefix'` (preserving SPA routes `/match/[id]` and `/player/[id]` without URL prefix churn), and `i18n/i18n.config.ts` defining Russian `pluralRules` (3-form `one | few | many`), `datetimeFormats`, and `numberFormats`.
   - Organize translations by domain under `i18n/locales/ru/`: `common.json`, `errors.json`, `search.json`, `match.json`, `player.json`, `build.json`, `threats.json`, and `coaching.json`.
2. **Runtime/Test Bridge for Non-Component `app/` Modules**:
   - Non-Vue modules (`app/services/deadlock/*`, `app/utils/formatters.ts`, `app/utils/chart-axes.ts`, `app/composables/*`) MUST resolve strings via `app/utils/i18n.ts` (`translate`, `getActiveLocale`).
   - `app/plugins/i18n-bridge.ts` binds `useNuxtApp().$i18n` at SPA startup, while `app/utils/i18n.ts` falls back to `i18n/locales/ru/{common,errors}.json` so Vitest unit tests execute cleanly without mounting Nuxt.
3. **Standardized Russian Date & Number Formatting**:
   - `formatMatchDateTime` MUST format timestamps via cached `Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })` -> `05.01.2026, 04:07` in `ru-RU`.
   - `app/` UI components SHOULD use `formatNumber` / `formatSoulsExact` instead of inline `.toLocaleString('ru-RU')`.
4. **Framework-Agnostic Bridge for `shared/analyzer/*` (Phase 3)**:
   - `shared/i18n/index.ts` exposes pure TypeScript helpers (`translateAnalyzer`, `formatSharedNumber`, `registerSharedTranslator`) backed by `i18n/locales/ru/{analyzer,analyzer-match,analyzer-advice}.json` as the single source of truth (no `vue`/`nuxt` imports in `shared/`).
   - `app/plugins/i18n-bridge.ts` connects the live `@nuxtjs/i18n` instance to `shared/i18n/index.ts` at SPA startup, while Vitest unit tests use the built-in JSON fallback with Russian 3-form plural rules.

### Alternatives Considered

- **Option A (Zero-dependency custom `shared/i18n/` engine)**: avoids adding `@nuxtjs/i18n`, but requires maintaining custom pluralization, lazy locale loading, and loses standard `vue-i18n` / WebStorm tooling support.
- **Option B (Selected - `@nuxtjs/i18n` with domain JSON files + thin bridge for non-Vue TS modules)**: adopts the standard Nuxt ecosystem while preserving `shared/` purity and zero-mock Vitest execution.

### Consequences

- Positive: All `app/` UI copy, labels, ARIA strings, and API error messages are aggregated in structured domain JSON files ready for adding `en` (or other locales); dates follow standard Russian `DD.MM.YYYY, HH:mm` formatting; native `vue-i18n` Russian plural rules replace ad-hoc plural helpers in `app/`.
- Trade-offs / Risks: Changing date strings from `05/01/26 04:07` to `05.01.2026, 04:07` slightly widens date metadata and may require reviewing/updating Playwright visual baselines; `shared/analyzer/*` strings remain Russian until Phase 3.
