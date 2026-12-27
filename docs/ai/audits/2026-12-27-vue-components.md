# Audit Report: Vue Components (`app/`)

## Audit Metadata

- **Date**: 2026-12-27
- **Target**: All 32 `.vue` files in `app/` (`app.vue`, 2 layouts, 3 pages, 10 UI primitives, 16 domain components) + `app/assets/scss/*` + `app/composables/useMatchAnalysis.ts`
- **Profile**: `arch + code + ui + verify` (`C01`-`C16`)
- **Static Analyzers Run**:
  - `eslint .` -> 0 errors
  - `stylelint "app/**/*.{scss,vue}"` -> 0 errors
  - `nuxt typecheck` (`vue-tsc`) -> 0 errors
  - `vitest run` -> 18 test files / 72 tests passed

## Executive Summary

| Severity | Confirmed Defect | Potential Risk | Improvement Suggestion | Total |
| --- | :---: | :---: | :---: | :---: |
| Critical | 0 | 0 | 0 | 0 |
| High | 2 | 0 | 0 | 2 |
| Medium | 6 | 2 | 0 | 8 |
| Low | 2 | 0 | 2 | 4 |

### Top Blockers / Priority Fixes

1. `UiPopover`: `@click.stop` on trigger prevents closing other open popovers.
2. `UiButton`: `disabled` and `loading` props are ignored when `to` (`<NuxtLink>`) is set.
3. `SoulIcon.vue`: uses a hand-crafted SVG instead of an official Deadlock game asset synced via `scripts/sync-assets.ts` (`CategoryIcon.vue` already uses real assets, though with a `brightness(1.55) saturate(1.25)` CSS filter on category tabs).
4. `UiPanel`, `UiSelect`, `match/[id]/index.vue`, `MatchSearchForm.vue`, `index.vue`: localized a11y, state, and asset-resolution defects.
5. Architectural coupling: 8 domain components rely on named `@container workspace-main` and `card.vue` uses 9 `:deep(...)` overrides for print grids; 6 SFCs are 520-610 lines long.

---

## Findings

### [High] `UiPopover`: `@click.stop` allows multiple popovers to stay open simultaneously
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C09 UI / UX, C04 Code Quality
- **File & Location**: `app/components/ui/Popover.vue:63-88`
- **Evidence**: `@click.stop="toggle"` on the trigger button while outside-click dismissal relies on `document.addEventListener('click', onDocumentClick)`.
- **Explanation**: Stopping propagation prevents clicks on a second popover's trigger from reaching `document`, so previously opened popovers remain open.
- **Impact**: Overlapping popovers on screens with multiple `ItemCard` instances.
- **Recommendation**: Remove `.stop` from `@click="toggle"` (`onDocumentClick` already checks `!rootEl.value.contains(event.target as Node)`).

### [High] `UiButton`: `disabled` and `loading` are ignored in link mode (`to`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality, C12 UI Kit Compliance, C15 Accessibility
- **File & Location**: `app/components/ui/Button.vue:41-47`
- **Evidence**: `:disabled="to ? undefined : isDisabled"` and CSS disabled styles scoped to `&:disabled`.
- **Explanation**: `<NuxtLink>` renders `<a>`, which does not support `disabled` attribute or `:disabled` pseudo-class.
- **Impact**: Disabled/loading link buttons remain interactive and visually enabled.
- **Recommendation**: Add `.ui-btn--disabled`, `:aria-disabled="to && isDisabled ? 'true' : undefined"`, `:tabindex="to && isDisabled ? -1 : undefined"`, and prevent navigation on click when `isDisabled`.

### [Medium] `UiPanel`: renders an empty heading (`<h2>`/`<h3>`) when `#actions` is provided without `title`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility, C12 UI Kit Compliance
- **File & Location**: `app/components/ui/Panel.vue:39-51`
- **Evidence**: `<component :is="headingTag" :id="headingId" class="ui-panel__title">{{ title }}</component>` lacks `v-if="title"`.
- **Explanation**: Using `UiPanel` with `#actions` and no `title` produces an empty heading element in the DOM.
- **Impact**: WCAG empty heading violation and extraneous layout node.
- **Recommendation**: Guard `.ui-panel__titles` with `v-if="title || eyebrow || subtitle"` and the heading with `v-if="title"`.

### [Medium] `UiSelect`: displays the first option when `modelValue` is empty or unmatched
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality, C15 Accessibility
- **File & Location**: `app/components/ui/Select.vue:41-47`
- **Evidence**: `const selectedIndex = computed(() => Math.max(0, props.options.findIndex(opt => opt.value === model.value)))`
- **Explanation**: Unmatched `model.value` (`findIndex === -1`) is clamped to `0`, falsely showing the first option as selected.
- **Impact**: Visual state diverges from bound `v-model`.
- **Recommendation**: Return `-1` from `selectedIndex` when unmatched, render empty/placeholder label when `-1`, and clamp only when initializing `activeIndex`.

### [Medium] Architectural coupling: named `@container workspace-main` and 9 `:deep(...)` print overrides in `card.vue`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture, C10 BEM / SCSS
- **File & Location**: `app/pages/match/[id]/card.vue:297-337` and 8 domain components (`BuildComparison.vue`, `BuildInsights.vue`, `CoachingActionList.vue`, `CoachingOverview.vue`, `EconomyCurveChart.vue`, `EnemyItemsList.vue`, `InvestmentComparison.vue`, `ThreatProfileCard.vue`)
- **Evidence**: Domain components query `@container workspace-main (min-width: ...)` and `card.vue` overrides private classes via `:deep(...)`.
- **Explanation**: Domain components break their responsive grid outside a `workspace-main` ancestor, and renaming internal BEM classes breaks PDF print layout.
- **Impact**: Reduced reusability and fragile print styling.
- **Recommendation**: Move `@media print` grid rules into each owning component (as already done in `ItemCard.vue`) and avoid hardcoding container names where unnecessary.

### [Medium] `index.vue`: hardcoded hero portrait paths bypassing `local-assets.json` and `loading="eager"` on hidden mobile portraits
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency, C13 Performance
- **File & Location**: `app/pages/index.vue:10-28`
- **Evidence**: Literal `'/game-assets/heroes/hero_...-card.webp'` strings and `<img ... loading="eager">` for all 8 portraits.
- **Explanation**: Hardcoded paths bypass `resolveHeroCardImage`; on viewports `< 640px`, 4 of 8 decorative portraits are clipped by `overflow: hidden` yet eagerly fetched.
- **Impact**: Risk of broken assets on resync and unnecessary network contention on mobile.
- **Recommendation**: Resolve via `resolveHeroCardImage`, add `decoding="async"`, and hide/defer portraits 5-8 on small screens.

### [Medium] A11y & history recording issues in `match/[id]/index.vue` and `MatchSearchForm.vue`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility, C04 Code Quality
- **File & Location**: `app/pages/match/[id]/index.vue:241-248, 354`, `app/components/MatchSearchForm.vue:59`
- **Evidence**:
  - `match/[id]/index.vue:244`: `<img :alt="roster.matchRank.label">` adjacent to `{{ roster.matchRank.label }}` duplicates screen-reader announcement.
  - `match/[id]/index.vue:354`: `<section class="workspace__main">` has no accessible name.
  - `MatchSearchForm.vue:59`: `record(cleaned)` records invalid/non-existent match IDs before API verification and duplicates `match/[id]/index.vue:21`.
- **Recommendation**: Set `alt="" aria-hidden="true"` on the rank icon, change `<section class="workspace__main">` to `<div>` (or add `aria-label`), and record recent matches only after `roster` loads successfully.

### [Medium] Large multi-responsibility SFCs (520-610 lines) and `order-step` duplication
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C05 Cognitive Complexity, C07 DRY / KISS / SOLID
- **File & Location**: `ThreatProfileCard.vue` (608), `CoachingOverview.vue` (587), `EconomyCurveChart.vue` (564), `match/[id]/index.vue` (549), `BuildComparison.vue` (528), `MatchRoster.vue` (524)
- **Explanation**: Multiple sub-views and animations (`@keyframes spin`) are co-located in single SFCs.
- **Recommendation**: Incrementally split sub-panels when modifying these modules.

### [Medium] `UiStat`: implicit HTML dependency on parent `<dl>`
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C01 Architecture, C15 Accessibility
- **File & Location**: `app/components/ui/Stat.vue:24-39`
- **Explanation**: Renders `<dt>` and `<dd>` inside `<div>`; valid today because all callers wrap in `<dl>`, but unsafe if reused standalone.
- **Recommendation**: Support a non-`<dl>` mode (`as?: 'dl-item' | 'div'`) or document the `<dl>` requirement.

### [Medium] `match/[id]/index.vue` + `useMatchAnalysis.ts`: dead `suppressInitialError` option with `Promise.all`
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C04 Code Quality, C01 Architecture
- **File & Location**: `app/pages/match/[id]/index.vue:46-75`, `app/composables/useMatchAnalysis.ts:134`
- **Explanation**: `hasRosterError` is updated only after `await Promise.all([rosterPromise, hydrateInitial()])`, so `suppressInitialError.value` is always `false` inside `hydrateInitial()`.
- **Recommendation**: Remove the dead `suppressInitialError` option from `useMatchAnalysis`.

### [Low] Minor defects in `CoachingActionList.vue`, `DeathMapPlot.vue`, `EconomyCurveChart.vue`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality, C11 Design Tokens
- **File & Location**:
  - `app/components/CoachingActionList.vue:33`: `0{{ idx + 1 }}` formats `10` as `010` -> use `String(idx + 1).padStart(2, '0')`.
  - `app/components/DeathMapPlot.vue:34-40`: map `<img>` lacks `width`, `height`, and `loading="lazy"`.
  - `app/components/EconomyCurveChart.vue:451`: `font-size: 10px` on SVG axis labels is below the 12px floor in `_tokens.scss`.

---

## Verified Clean Areas

- **Design Tokens & ITCSS/SCSS**: 100% scoped styles, zero hardcoded hex/rgb colors in `.vue` files, zero `!important`, nesting `<= 3`, clean `@layer reset, base, objects`.
- **Architecture Boundaries**: `app/components/ui/*` is domain-agnostic; pages only call `/api/*`; URL query + local reactivity without unnecessary Pinia.
- **Security**: Zero `v-html` / `innerHTML`; external link uses `rel="noopener noreferrer"`.
- **Baseline Accessibility**: skip-link, `prefers-reduced-motion`, `focus-ring`, keyboard support in `UiSegmented`, `UiSelect`, `EconomyCurveChart`, `DeathMapPlot`.
