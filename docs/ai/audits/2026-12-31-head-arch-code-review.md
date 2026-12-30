# Code & Architecture Review - `HEAD` (`d45f748`)

## Audit Metadata

- **Target**: `HEAD` `d45f748` (`fix(ui): consolidate color tokens and resolve UI kit, chart, and a11y audit defects`, 22 files, `+274 / -104`)
- **Date**: 2026-12-31
- **Profile / Criteria**: `arch` (`C01`, `C02`, `C03`, `C08`) + `code` (`C04`, `C05`, `C06`, `C07`) + `verify` (`C16` + static analyzers)
- **Stack**: Nuxt `4.7.1` (`ssr: false`), Vue `3.5.48`, Vue Router `5.7.7`, TypeScript `6.0.3` (`strict: true`), Sass `2.3.0`, ESLint `10.17.0`, Stylelint `18.3.0`, Vitest `5.1.2`
- **Static Tools Run**:
  - `nuxt typecheck`: PASS (`4.91s`, 0 errors)
  - `eslint app shared tests`: PASS (0 errors, 0 warnings)
  - `eslint .`: FAIL (18 errors in `docs/ai/audits/2026-12-29-full-audit.md` prior to ignoring `docs/ai/audits/**`)
  - `stylelint "app/**/*.{scss,vue}"`: PASS (0 errors)
  - `vitest run`: PASS (23 files, 117 tests)

## Executive Summary

- **Severity**: Critical: `0`, High: `0`, Medium: `2`, Low: `3`, Informational: `0`
- **Finding Type**: Confirmed Defect: `2`, Potential Risk: `1`, Assumption: `0`, Improvement Suggestion: `2`
- **Blockers**: No blockers in `d45f748`. All 20 removed CSS tokens have 0 remaining references, layer boundaries are intact, and changes comply with `ADR-0005` and `ADR-0007`.

## Findings

### [Medium] Duplicated chart geometry, tick/axis calculation, and keyboard/pointer interaction
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C07 DRY / KISS / SOLID (also C05 Cognitive Complexity)
- **File & Location**: `app/widgets/match/MatchTimelineChart.vue:51-294`, `app/widgets/coaching/CoachingEconomyChart.vue:27-246`
- **Evidence**: Commit `d45f748` applied an identical 71-line patch (`+59 / -12`) to both components (5-tick `yTicks` with `isMinor`, 5-minute `xTicks` with `trailingGap`, `ArrowUp`/`ArrowDown` keydown handling, and responsive CSS).
- **Explanation**: Parallel copies of non-trivial SVG chart geometry and interaction mechanics force lockstep edits and risk behavioral divergence.
- **Impact**: Higher maintenance cost and regression risk when fixes are applied to only one chart.
- **Recommendation**: Extract shared pure axis/tick/phase-band and keyboard/nearest-point helpers into `app/utils/chart-axes.ts` and cover with unit tests.

### [Medium] `eslint .` fails on audit reports under `docs/ai/audits/`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C08 Project Agreements / C16 Verify
- **File & Location**: `eslint.config.ts:15-24`, `docs/ai/audits/2026-12-29-full-audit.md`
- **Evidence**: `pnpm run lint` (`eslint .`) failed with 18 parsing/formatting errors on partial code snippets inside `docs/ai/audits/2026-12-29-full-audit.md`.
- **Explanation**: `@antfu/eslint-config` lints Markdown code blocks by default, and `docs/ai/audits/**` was not in `ignores`.
- **Impact**: Mandatory verification (`pnpm lint` / `pnpm check`) fails whenever an audit report with code excerpts is saved.
- **Recommendation**: Add `'docs/ai/audits/**'` to `ignores` in `eslint.config.ts`.

### [Low] Unused `MeterMarker.label` prop property in `UiMeter`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Clean Code
- **File & Location**: `app/components/ui/Meter.vue:8-12, 62-69`, `app/widgets/build/BuildInvestments.vue:21-24`
- **Evidence**: Commit `d45f748` removed `:title="marker.label"` from `.ui-meter__marker`, leaving `MeterMarker.label?: string` unread while `BuildInvestments.vue` still populates it.
- **Explanation**: Unread fields on a public UI primitive interface create misleading API surface.
- **Impact**: Minor contract drift between `UiMeter` and callers.
- **Recommendation**: Remove `label?: string` from `MeterMarker` and `SPIKE_MARKERS` in `BuildInvestments.vue`.

### [Low] Unused `@include focus-ring` on non-focusable `.ui-popover__content`
- **Finding Type**: Improvement Suggestion
- **Confidence**: High
- **Category**: C04 Code Quality / Clean Code
- **File & Location**: `app/components/ui/Popover.vue:193-204, 267-303`
- **Evidence**: `tabindex="-1"` moved to `.ui-popover__scroll` with its own `@include focus-ring`, leaving `@include focus-ring` on `.ui-popover__content` unused.
- **Explanation**: `.ui-popover__content` is no longer focusable, making its focus-ring rule dead CSS.
- **Impact**: Negligible runtime impact; minor stylesheet clutter.
- **Recommendation**: Remove `@include focus-ring;` from `&__content`.

### [Low] Missing unit tests for chart X-axis `trailingGap` tick logic
- **Finding Type**: Improvement Suggestion
- **Confidence**: High
- **Category**: C16 Testing
- **File & Location**: `app/widgets/match/MatchTimelineChart.vue:129-160`, `app/widgets/coaching/CoachingEconomyChart.vue:110-140`
- **Evidence**: `vitest run` had no tests covering the `trailingGap >= 4` / `trailingGap >= 2 && xTicks.length > 1` branching.
- **Explanation**: Pure tick-clamping math is easy to regress on short or edge-case match durations.
- **Impact**: Reduced confidence on edge-case chart durations.
- **Recommendation**: Add Vitest unit tests for `app/utils/chart-axes.ts` covering `trailingGap` 0..4, short matches (`maxMin < 5`), Y-ticks, phase bands, nearest-point lookup, and keyboard navigation.

## Verified Clean Areas

- **C01 Architecture**: `app/components/ui/` remains domain-agnostic; `shared/` untouched.
- **C02 Consistency & C08 Agreements**: All 20 removed tokens in `_tokens.scss` have 0 remaining references; copy, typography, and `:title` updates match `ADR-0007`.
- **C03 Regression**: `UiSelect` `.stop` prevents menu reopen; `UiInput` merges `errorId` + `describedBy`; `UiSegmented` guards `aria-controls` on `idPrefix` and keeps tablist reachable via `activeTabIndex`; `BuildInvestments` narrows bonus color selector cleanly.
- **C06 Algorithmic Complexity**: No `O(n^2)` loops or watcher cascades introduced.
