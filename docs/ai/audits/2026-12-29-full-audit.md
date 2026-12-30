# Комплексный аудит проекта `LOCK+` (`lock-plus`)

## Метаданные аудита

- **Цель**: `/home/samosvalishe/WebstormProjects/lock+` (полный проект: `app/`, `shared/`, `tests/`, `scripts/`, `public/fonts/`, конфиги и документация)
- **Дата**: 2026-12-29
- **Режим**: Consulting Mode (read-only)
- **Профиль**: `full` (`C01`-`C16` + статические анализаторы)
- **Обнаруженный стек и версии** (`package.json`, `nuxt.config.ts`):
  - Nuxt `^4.7.1` (`ssr: false`, чистый клиентский SPA, `nuxt generate`), Vue `^3.5.48` (`<script setup lang="ts">`), Vue Router `^5.7.7`
  - TypeScript `^6.0.3` (`strict: true`), `vue-tsc ^3.4.5`
  - Sass `^2.3.0` (ITCSS + CSS Cascade Layers + BEM), `@lucide/vue ^1.96.0`, `deadlock_api_client` (`axios ^1.18.0`)
  - ESLint `^10.17.0` (`@antfu/eslint-config ^10.0.0`, `eslint-plugin-slop`, `eslint-plugin-sonarjs`, `eslint-plugin-vuejs-accessibility`), Stylelint `^18.3.0`, Vitest `^5.1.2`
  - Backend-манифесты (`go.mod`, `build.gradle.kts`, `server/`) отсутствуют (соответствует `ADR-0005`).
- **Проверенные проектные соглашения**: `AGENTS.md`, `docs/ai/decisions.md` (принятые: `ADR-0001`, `ADR-0002`, `ADR-0004`, `ADR-0005`, `ADR-0007`; в статусе `proposed`: `ADR-0003`, `ADR-0006`), `docs/design-system.md`. Файлы `docs/ai/architecture.md` и `docs/ai/conventions.md` отсутствуют.

### Результаты статического анализа и тестов

| Инструмент | Команда | Статус | Детали |
|---|---|---|---|
| TypeScript / Vue | `pnpm typecheck` (`nuxt typecheck`) | PASS (exit 0) | 0 ошибок (2.64s) |
| ESLint + SonarJS + A11y + Antislop | `pnpm lint` (`eslint .`) | PASS (exit 0) | 0 ошибок, 0 предупреждений |
| Stylelint | `pnpm lint:styles` | PASS (exit 0) | 0 ошибок, 0 предупреждений |
| Vitest | `pnpm test` (`vitest run`) | PASS (exit 0) | 23/23 файла, 117/117 тестов (1.09s) |

---

## Executive Summary

Кодовая база находится в хорошем инженерном состоянии: все 4 автоматические проверки проходят с нулем ошибок, соблюдается чистота слоев (`shared/` без импортов Vue/Nuxt/API, `app/components/ui/` без доменных сервисов), отсутствуют `@ts-ignore`/`eslint-disable`/`stylelint-disable`/`any`/`v-html`.

Тем не менее ручной аудит выявил **31 реальную находку**:

- **По Severity**: `Critical: 0` | `High: 5` | `Medium: 16` | `Low: 8` | `Informational: 2`
- **По Finding Type**: `Confirmed Defect: 23` | `Potential Risk: 5` | `Improvement Suggestion: 2` | `Assumption: 1` (и 1 информационная заметка)

### Главные блокеры (`High`)

1. **Инверсия свайпа линий 2v2** в `shared/analyzer/coaching-laning.ts` - при одностороннем свапе дуо-линии алгоритм переворачивает линии у обеих команд одновременно, искажая лайнинг-метрики, рейтинг и коучинг.
2. **Семантическая ошибка перспективы победителя** в `MatchVerdictPanel.vue` + `match-overview.ts` - заголовок `"За счёт чего победила <Команда>"` выводит список дефицитов этой команды (`"Проигранная стадия линий"`, `"Нехватка Hard CC"`).
3. **Нарушение `ADR-0004`** в `app/services/deadlock/analytics.ts` - `mapSingleHeroBenchmarkRow` подставляет фиктивное `matches = 30`, когда `playerStatsMetrics(bucket="hero")` не возвращает счетчик матчей.
4. **Баг клавиатурного выбора в `UiSelect`** - `Enter`/`Space` на сфокусированном `<li role="option">` всплывает к `<ul>` и мгновенно переоткрывает меню.
5. **Нарушение WCAG 2.1 AA 1.4.11 в `UiSegmented`** - контраст `:focus-visible` контура на активной вкладке/сегменте составляет `2.08:1` при минимуме `3:1`.

---

## Findings

### High

#### [HIGH] Инверсия свайпа линий 2v2 в `detectEffectiveLane` / `computeEffectiveLaneMap`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C04 Code Quality / C08 Project Agreements (`ADR-0001`)
- **File & Location**: `shared/analyzer/coaching-laning.ts:131-171`, `shared/analyzer/coaching-laning.ts:416-427`
- **Evidence**:
```ts
const enemyBySlot = new Map<number, MatchPlayer>()
for (const p of match.players) {
  if (p.team !== player.team && p.assignedLane > 0)
    enemyBySlot.set(p.playerSlot, p)
}
...
const isSwapped = topLane !== assigned && topDmg / totalLaneDmg >= 0.65 && assignedDmg / totalLaneDmg <= 0.2
return {
  effectiveLane: isSwapped ? topLane : assigned,
  laneSwapped: isSwapped,
}
```
- **Explanation**: `detectEffectiveLane` вычисляет линию каждого игрока независимо, ориентируясь на сырой `assignedLane` врагов. При стандартном одностороннем 2v2 свапе (Команда 0 остается на линиях 1 и 4, Команда 1 меняет дуо 1 <-> 4) игроки Команды 0 с линии 1 обмениваются уроном с врагами, чей `assignedLane === 4`, а враги с `assignedLane === 4` - с игроками `assignedLane === 1`. В результате `computeEffectiveLaneMap` инвертирует линии у всех 8 игроков сразу (`1 -> 4`, `4 -> 1`), сводя их в пару с теми, кто реально ушел на другую линию, и проверяя Guardian не той линии.
- **Impact**: Искажает `laneOpponents`, `laneDiffAt9m`, `guardianOutcome`, столп `laning` в рейтинге `S+..F`, сводку линий в `MatchOverviewSummary` и блок лайнинга в коучинге при любом полном свапе дуо-линии.
- **Recommendation**: Определять эффективные линии совместно для обеих команд: привязывать физическую линию по урону по Guardian / ранним позициям `matchPaths` (если доступны) либо кластеризовать двудольный граф урона 0-9 мин без симметричного двойного переворота.

#### [HIGH] Заголовок `"За счёт чего победила..."` в `MatchVerdictPanel` выводит дефициты победившей команды
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C02 Consistency / C09 UI / UX
- **File & Location**: `app/widgets/match/MatchVerdictPanel.vue:370-373`, `shared/analyzer/match-overview.ts:694-941`
- **Evidence**:
```vue
<!-- MatchVerdictPanel.vue:370-373 -->
<h3 id="verdict-causes-heading" class="verdict-causes__title">
  {{ activeTeamIndex === winningTeam
    ? `За счёт чего победила ${formatTeamName(activeTeamIndex)}`
    : `Чего не хватило ${formatTeamName(activeTeamIndex)} для победы` }}
</h3>
```
```ts
// match-overview.ts:705, 761, 825, 845, 862 (вызывается одинаково для team=0 и team=1)
title: 'Дефицит Flex-слотов и давление на объекты'
title: 'Проигранная стадия линий (0-9 мин)'
title: 'Нехватка жесткого контроля (Hard CC)'
title: 'Дефицит антихила против сустейна врага'
```
- **Explanation**: `buildRootCausesForTeam` в `match-overview.ts` считает только дефициты команды (`enemy - own`), независимо от того, победила команда или проиграла (позитивный текст появляется только в фоллбэке `causes.length === 0`). Когда пользователь переключает тумблер перспективы на победившую команду (особенно в камбэк-матчах), под заголовком `"За счёт чего победила Hidden King"` отображаются карточки `"Проигранная стадия линий (0-9 мин)"`, `"Нехватка Hard CC"` или `"Дефицит антихила"`.
- **Impact**: Прямое логическое противоречие в ключевом аналитическом виджете обзора матча.
- **Recommendation**: Либо генерировать для `team === winningTeam` причины преимущества (`own - enemy`: выигранные линии, контроль Mid-Boss/Walker, перевес по Hard CC/антихилу), либо скорректировать заголовок для победившей команды (например, `"Слабые места и риски <Команды>"`) если цель - показать уязвимости победителя.

#### [HIGH] Фабрикация размера выборки `matches` в `mapSingleHeroBenchmarkRow` нарушает принятый ADR-0004
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C08 Project Agreements (`ADR-0004`) / C04 Code Quality
- **File & Location**: `app/services/deadlock/analytics.ts:961-989`
- **Evidence**:
```ts
const reportedMatches = extractBucketMatchCount(row)
if (reportedMatches !== null && reportedMatches < HERO_BENCHMARK_MIN_MATCHES)
  return null
const hasReliableSpread = (netWorthPerMin?.std ?? 0) > 0 || (playerDamagePerMin?.std ?? 0) > 0
if (reportedMatches === null && !hasReliableSpread)
  return null

return {
  heroId: row.bucket,
  matches: reportedMatches ?? HERO_BENCHMARK_MIN_MATCHES,
```
- **Explanation**: Тип `PlayerStatsMetricsBucket` в `deadlock_api_client` не содержит полей `total_matches`/`matches` (`reportedMatches` равно `null`). Условие `hasReliableSpread` (`std > 0`) выполняется уже при 2 разных наблюдениях, после чего код подставляет синтетическое `matches = 30` (`HERO_BENCHMARK_MIN_MATCHES`), что напрямую нарушает принятый `ADR-0004` ("Hero benchmarks MUST NOT fabricate sample counts").
- **Impact**: Малочисленные выборки (например, 2-10 матчей после крупного патча или на верхних рангах) проходят проверку `bench.matches >= HERO_BENCHMARK_MIN_MATCHES` в `shared/analyzer/match-ratings.ts:545` и смещают оценки `S+..F`.
- **Recommendation**: Требовать реальный `reportedMatches >= HERO_BENCHMARK_MIN_MATCHES` в `mapSingleHeroBenchmarkRow` либо использовать фоллбэк `gameStats(bucket="hero")` (где присутствует реальный `total_matches`), когда `playerStatsMetrics` не возвращает объем выборки.

#### [HIGH] `UiSelect`: `Enter`/`Space` на сфокусированном `<li role="option">` всплывает к `<ul>` и переоткрывает меню
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility / C04 Code Quality
- **File & Location**: `app/components/ui/Select.vue:130-135`, `app/components/ui/Select.vue:239`, `app/components/ui/Select.vue:254-255`
- **Evidence**:
```vue
<ul ... @keydown="onTriggerKeydown">
  <li ... tabindex="-1"
    @keydown.enter.prevent="selectByIndex(idx)"
    @keydown.space.prevent="selectByIndex(idx)"
  >
```
```ts
if (event.key === 'Enter' || event.key === ' ') {
  event.preventDefault()
  if (!isOpen.value)
    openMenu()
  else
    selectByIndex(activeIndex.value)
```
- **Explanation**: При нажатии `Enter`/`Space` на сфокусированном `<li>` (например, через курсор скринридера) обработчик `<li>` синхронно вызывает `selectByIndex(idx)` -> `closeMenu(true)` (`isOpen.value = false`). Из-за отсутствия `.stop` событие всплывает к `<ul @keydown="onTriggerKeydown">`, где `if (!isOpen.value)` оказывается `true` и меню немедленно открывается снова.
- **Impact**: Пользователи клавиатуры/AT не могут подтвердить выбор и закрыть выпадающий список напрямую с элемента опции.
- **Recommendation**: Добавить `.stop` (`@keydown.enter.prevent.stop` / `@keydown.space.prevent.stop`) либо убрать дублирующие обработчики с `<li>`, так как `<ul>` уже обрабатывает `Enter`/`Space` через `activeIndex`.

#### [HIGH] `UiSegmented`: контур `:focus-visible` на активном элементе не проходит контраст WCAG 2.1 AA (`2.08:1`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility (WCAG 2.1 SC 1.4.11)
- **File & Location**: `app/components/ui/Segmented.vue:199-214`, `app/assets/scss/_tokens.scss:16, 31`
- **Evidence**:
```scss
&:focus-visible {
  outline: 2px solid var(--color-border-brass); // #d4922a
  outline-offset: -3px;
  box-shadow: none;
}
&--active {
  color: var(--color-caption-fg);
  background: var(--color-caption-bg); // #f0e3ca
}
```
- **Explanation**: Внутренний фокус-контур (`outline-offset: -3px`) цвета `--color-border-brass` (`#d4922a`) рисуется поверх светлого фона активного таба/сегмента `--color-caption-bg` (`#f0e3ca`). Расчетный контраст `#d4922a` на `#f0e3ca` равен **2.08:1**, что ниже минимума `3:1` по WCAG AA SC 1.4.11 для UI-индикаторов фокуса.
- **Impact**: При клавиатурной навигации по вкладкам и переключателям фокус на активном пункте плохо различим.
- **Recommendation**: Для `.ui-segmented__btn--active:focus-visible` использовать `outline-color: var(--color-caption-fg)` (`#120e0a` на `#f0e3ca` дает `15.14:1`).

---

### Medium

#### [MEDIUM] Ошибки сети и таймауты Axios классифицируются как HTTP 502 (мертвая ветка `isNetworkError`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C04 Code Quality / C08 Project Agreements (`ADR-0005`)
- **File & Location**: `app/services/deadlock/api.ts:132-156`, `app/services/deadlock/api.ts:187-192`
- **Evidence**:
```ts
if ('response' in record) {
  const response = record.response as { status?: unknown, headers?: Record<string, unknown> } | undefined
  if (!response)
    return { status: 0, retryAfter: null, isNetworkError: true }
```
- **Explanation**: В `axios ^1.18.0` конструктор `AxiosError` присваивает `this.response` только при наличии ответа. При сетевом сбое (`ERR_NETWORK`: офлайн, CORS, блокировщик рекламы) или таймауте (`ECONNABORTED`/`ETIMEDOUT`) свойство `'response' in err` ложно, поэтому ветка `isNetworkError` недостижима и ошибка падает в общий фоллбэк HTTP `502`.
- **Impact**: Пользователи с блокировщиками рекламы или обрывом сети не видят диагностическое сообщение о подключении/adblocker, заложенное в `ADR-0005`.
- **Recommendation**: Определять сетевые ошибки и таймауты через `record.isAxiosError === true && !record.response` или `record.code === 'ERR_NETWORK' || record.code === 'ECONNABORTED' || record.code === 'ETIMEDOUT'`.

#### [MEDIUM] Гонка устаревшего ответа в `useMatchAnalysis` (`cancelPending` не инкрементирует `requestSeq`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C13 Performance
- **File & Location**: `app/composables/useMatchAnalysis.ts:23-67`, `app/composables/useMatchAnalysis.ts:84-112`
- **Evidence**:
```ts
function cancelPending() {
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
  if (activeAbortController) { activeAbortController.abort(); activeAbortController = null }
}
...
// catch:
if (analysis.value?.player.accountId !== player)
  analysis.value = null
```
- **Explanation**: 1) `cancelPending()` вызывает `abort()`, не увеличивая `requestSeq`. Если предыдущий `loadMatchBuildAnalysis` успел зарезолвиться на микротаске, а watcher уже сбросил состояние (возврат к обзору матча) или поставил новый запрос в 150ms debounce, `fetchNow` проходит `seq === requestSeq` и записывает устаревший `analysis` + `loading = false`. 2) В `catch` проверяется только `accountId !== player` без проверки `matchId !== Number(id)` - при переходе между матчами одного игрока ошибка нового матча оставляет досье старого матча.
- **Impact**: Мигание чужого/старого досье при быстром переключении игроков, при возврате к обзору матча или при ошибке загрузки другого матча того же игрока.
- **Recommendation**: Инкрементировать `requestSeq += 1` внутри `cancelPending()`, проверять `controller.signal.aborted` после `await`, и в `catch` проверять `analysis.value?.matchId !== Number(id) || analysis.value?.player.accountId !== player`.

#### [MEDIUM] Необратимое отравление кеша сессии в `useSemanticIconsFallback`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C07 DRY / C13 Performance
- **File & Location**: `app/composables/useSemanticIconsFallback.ts:12-28`, `app/services/deadlock/catalog.ts:155-199`
- **Evidence**:
```ts
if (fallbackIcons.value)
  return fallbackIcons.value
if (!inFlightRequest) {
  inFlightRequest = fetchDeadlockIcons().then((data) => {
    fallbackIcons.value = data
    return data
  })
```
- **Explanation**: `fetchDeadlockIcons()` перехватывает сбои и всегда возвращает объект `DeadlockSemanticIcons` (с пустыми строками при падении бакета). Хотя `catalog.ts` защищен от кеширования пустого результата и использует 90s TTL при частичном сбое, `useSemanticIconsFallback` безусловно сохраняет `data` в `useState` и блокирует повторные попытки на всю сессию SPA.
- **Impact**: Единичный сетевой сбой навсегда оставляет fallback-иконки пустыми до полной перезагрузки страницы.
- **Recommendation**: Записывать в `fallbackIcons.value` только непустой результат (`Object.values(data).some(Boolean)`) и опираться на уже существующую дедупликацию `inFlightIcons` и TTL в `catalog.ts`.

#### [MEDIUM] Очередь ClickHouse-запросов в `fetchHeroCoreAnalytics` продолжает отправку после `429`/`503`, а partial-TTL не пробрасывается в кеши `orchestrator.ts`
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C06 Algorithmic Complexity / C08 Project Agreements (`ADR-0002`, `ADR-0005`) / C13 Performance
- **File & Location**: `app/services/deadlock/analytics.ts:398-545, 633-641, 898`, `app/services/deadlock/orchestrator.ts:135-143, 198-200`
- **Evidence**:
```ts
// analytics.ts:404-412
const runOptional = <T>(call: () => Promise<{ data: T }>, fallback: T): Promise<T> =>
  withClickhouseSlot(() => runApiCall(call), upstreamSignal).catch((err: unknown): T => {
    if (isAbortError(err)) throw err
    hadPartialFailure = true
    if (isOverloadError(err)) hadOverloadFailure = true
    return fallback
  })
// analytics.ts:898: hadPartialFailure не учитывает сбои matchupStats/laneStats/laneMatchupBenchmark
// orchestrator.ts:141,199: overviewCache и replayCache всегда пишутся на 10 мин без учета partial catalog/match
```
- **Explanation**: 1) `fetchHeroCoreAnalytics` ставит в `withClickhouseSlot` до 12 запросов (3 активных, 9 в очереди). Если один из первых возвращает `429`/`503`, оставшиеся 9 все равно отправляются в перегруженный ClickHouse. 2) Ошибки в `fetchScopedEnemyItemStats`, `fetchLaneMatchupSafe`, `fetchPlayerHeroBaseline` не пробрасывают `hadPartialFailure` и не ставят 90s overload-cooldown. 3) `overviewCache` и `replayCache` кешируют данные на 10 минут даже при 90s partial-сбое `catalog.ts` (например, если не загрузилась карта или способности).
- **Impact**: Усиление нагрузки на IP-квоту во время `429`/`503` и кеширование неполных данных на 10 минут вместо 90 секунд.
- **Recommendation**: Добавить bundle-флаг short-circuit в `runOptional` при получении `429`/`503`; пробрасывать `hadPartialFailure` из scoped/baseline/catalog/match в `orchestrator.ts` для применения `90s` TTL.

#### [MEDIUM] Статистические искажения: недооценка `shrunkSe` в `matchup-bayes.ts` и немонотонный штраф малых выборок в `candidate-pool.ts`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C08 Project Agreements (`ADR-0004`)
- **File & Location**: `shared/analyzer/matchup-bayes.ts:285-296`, `shared/analyzer/candidate-pool.ts:408-417`
- **Evidence**:
```ts
// matchup-bayes.ts:290-291 (pooled - подмножество overall, ковариация > 0)
const shrunkSe = Math.hypot(alpha * pooled.se, (1 - alpha) * overallSe)

// candidate-pool.ts:414-415 (при 50% WR: n=50 -> -0.0071, n=300 -> -0.0236, n=5000 -> -0.0109)
if (bs && bs.matches > 0)
  return (bs.matches / (bs.matches + 300)) * clamp(wilsonLowerBound(bs.wins, bs.matches) - 0.5, -0.05, 0.05)
```
- **Explanation**: 1) В `buildStateConditionedWpaMap` формула `Math.hypot` предполагает независимость `pooled` и `overall`, хотя `pooled` - подмножество тех же матчей (`Cov > 0`). При `alpha = 0.5` ошибка `shrunkSe` искусственно занижается до ~29.3%, давая +0.57 п.п. фиктивной уверенности к `effectiveWpaLow`. 2) В фоллбэке `computeItemFlowDelta` (когда нет `flowData`) умножение `n/(n+300)` на `wilsonLowerBound - 0.5` создает U-образный штраф: нейтральный предмет с 300 матчами штрафуется в 3.3 раза сильнее, чем с 50 матчами.
- **Impact**: Систематическое смещение ранжирования кандидатов билда в пользу средневыборочных state-WPA предметов и шумных маловыборочных предметов при отсутствии `flowData`.
- **Recommendation**: В `matchup-bayes.ts` использовать ковариационно-безопасную оценку SE (`alpha * pooled.se + (1 - alpha) * overallSe` или с `rho = sqrt(pooledEff / overallEff)`). В `candidate-pool.ts` заменить фоллбэк на монотонную Empirical Bayes оценку `clamp(((bs.wins + 150) / (bs.matches + 300)) - 0.5, -0.05, 0.05)`.

#### [MEDIUM] Расхождение кривой экономики `buildEconomyCurve` с `endBench` на краях длительности матча
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C04 Code Quality
- **File & Location**: `shared/analyzer/coaching.ts:127-135`, `shared/analyzer/coaching.ts:191-212`
- **Evidence**:
```ts
const clampedTimeS = clamp(targetTimeS, sortedCurve[0]!.gameTimeS, sortedCurve.at(-1)!.gameTimeS)
...
const bench = interpolateCurvePoint(curve, snap.timeStampS)
```
- **Explanation**: Итоговые метрики (`benchSoulsPerMin`, `netWorthZScore`) масштабируют `endBench` через `scaleEndBenchToDuration`, а `buildEconomyCurve` жестко зажимает время `snap.timeStampS` в границы кривой. На ранних минутах (до первой точки кривой) норма завышается, создавая фиктивный провал; в долгих матчах (после последней точки кривой, обрезанной по `MIN_CURVE_POINT_SAMPLES = 10`) норма замирает горизонтально, рисуя фиктивный рост преимущества.
- **Impact**: График экономики в коучинге противоречит текстовым показателям темпа фарма на том же экране.
- **Recommendation**: Масштабировать `benchNw` пропорционально времени за пределами `lastPt.gameTimeS` (согласованно с `scaleEndBenchToDuration`) и линейно от нуля (или `null`) до `firstPt.gameTimeS`.

#### [MEDIUM] `threat-profile.ts` игнорирует свапы линий и пропускает `UnknownAbility`/`Misc` на `statType === 4`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C04 Code Quality / C08 Project Agreements (`ADR-0001`)
- **File & Location**: `shared/analyzer/threat-profile.ts:288-307`, `shared/analyzer/threat-profile.ts:1012-1014`
- **Evidence**:
```ts
// threat-profile.ts:1012-1014
const laneEnemies = targetPlayer.assignedLane > 0
  ? enemies.filter(e => e.assignedLane === targetPlayer.assignedLane)
  : []
// threat-profile.ts:299-307 (statType === 4 не проверяет !IGNORED_SPECIFIC_SOURCES.has(sourceName))
if (statType === 4) {
  ...
  recordSpecificSource(agg.specificSources, dealerSlot, sourceName, 0, tp.finalValue)
}
```
- **Explanation**: 1) `buildThreatProfile` не использует `computeEffectiveLaneMap`, поэтому при свапе линии ранние угрозы и порядок закупки строятся против неверных оппонентов. 2) Для `statType === 4` (летальный урон) отсутствует фильтр `IGNORED_SPECIFIC_SOURCES`, примененный для `statType === 0`.
- **Impact**: Несогласованность оппонентов на линии между коучингом и профилем угроз; попадание технических строк `UnknownAbility`/`Misc` в `topSources`.
- **Recommendation**: Переиспользовать `computeEffectiveLaneMap` (после исправления свайпов 2v2) и добавить проверку `!IGNORED_SPECIFIC_SOURCES.has(sourceName)` перед `recordSpecificSource` в ветке `statType === 4`.

#### [MEDIUM] Поиск по словарям без защиты от `Object.prototype` ключей (`constructor`, `toString`) в `shared/`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C14 Security / C04 Code Quality
- **File & Location**: `shared/analyzer/item-tags.ts:390-431`, `shared/utils/local-assets.ts:17-27`, `shared/analyzer/threat-profile.ts:32`, `shared/analyzer/off-meta.ts:28`, `shared/analyzer/match-ratings.ts:154`
- **Evidence**:
```ts
// shared/analyzer/item-tags.ts:429-431
const manual = LEGACY_ITEM_COUNTER_WEIGHTS[itemOrClassName]
if (manual && manual.length > 0)
  return manual
// shared/utils/local-assets.ts:25-27
return localAssets.items[className] || remoteFallback
```
- **Explanation**: Обращение к обычным объектам по строковым ключам из внешнего API наследует `Object.prototype`. Вызов `getItemTags('constructor')` возвращает функцию `Object` (у которой `.length === 1`) и падает с `TypeError` на `weighted.map(...)`; `resolveItemImage('toString', url)` возвращает `[Function: toString]`.
- **Impact**: Потенциальный runtime-краш или порча URL/классификации урона при коллизии API-строки с ключом прототипа.
- **Recommendation**: Использовать `Map`, `Object.create(null)` или `Object.hasOwn(dict, key)` для всех строковых таблиц поиска, индексируемых данными API.

#### [MEDIUM] Неопределенная CSS-переменная `--shadow-ink-lg` в `app/pages/index.vue` сбрасывает тень при `:hover`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C11 Design Tokens / C09 UI / UX
- **File & Location**: `app/pages/index.vue:388-390`, `app/assets/scss/_tokens.scss:149-155`
- **Evidence**:
```scss
// app/pages/index.vue:388-390
&:hover {
  box-shadow: var(--bevel-panel), var(--shadow-ink-lg);
}
```
- **Explanation**: В `_tokens.scss` определены `--shadow-ink-xs`, `--shadow-ink-sm`, `--shadow-ink-md` и `--shadow-ink-climax`, но `--shadow-ink-lg` отсутствует. По спецификации CSS Custom Properties неразрешенная `var()` делает все объявление `box-shadow` невалидным на этапе вычисления (IACVT), полностью убирая и `--bevel-panel`, и тень при наведении на карточки героев главной страницы.
- **Impact**: При наведении на карточки героев на главной странице их тень и фаска исчезают вместо усиления.
- **Recommendation**: Добавить `--shadow-ink-lg: 7px 7px 0 var(--color-ink-shadow);` в `_tokens.scss` либо заменить на `--shadow-ink-climax`.

#### [MEDIUM] Захардкоженные hex / `rgb()` цвета в обход `_tokens.scss` (`CoachingDeathMap`, `BuildItemCard`, `MatchReplayMap`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C11 Design Tokens / C08 Project Agreements (`ADR-0007`)
- **File & Location**: `app/widgets/coaching/CoachingDeathMap.vue:195-293`, `app/widgets/build/BuildItemCard.vue:315-316`, `app/widgets/match/MatchReplayMap.vue:341`
- **Evidence**:
```scss
/* CoachingDeathMap.vue: 13 hex-литералов (#f0a12d, #88b0ff, #e09224, #f3e7d1, #ff6961, #e69b2a, #b87df2) */
/* BuildItemCard.vue:315-316 */
background: #17120c;
color: #f3e7d1;
/* MatchReplayMap.vue:341 */
stroke: rgb(243 231 209 / 28%);
```
- **Explanation**: 15 захардкоженных hex-цветов и 1 `rgb()` обходят семантические токены `_tokens.scss` (`--color-team-amber`, `--color-team-sapphire-bright`, `--color-border-brass`, `--color-art-well`, `--color-art-well-fg`, `--color-status-danger`, `--color-weapon`, `--color-spirit`, `--color-border-default`).
- **Impact**: Визуальный дрейф оттенков относительно остального UI и нарушение единого источника правды дизайн-токенов.
- **Recommendation**: Заменить литералы на существующие семантические CSS-переменные из `_tokens.scss`.

#### [MEDIUM] Конфликт специфичности в `BuildInvestments` перебивает приглушенный цвет бонусов текущего билда
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C10 BEM / SCSS / C09 UI / UX
- **File & Location**: `app/widgets/build/BuildInvestments.vue:93-95, 165-175, 250-256`
- **Evidence**:
```scss
// L165-175: специфичность (0, 3, 0) с [data-v]
&--weapon .build-investments-row__bonus { color: var(--color-weapon-light); }
// L250-256: специфичность (0, 2, 0) с [data-v] - всегда перебивается
&__bonus {
  &--actual { color: var(--color-text-secondary); }
}
```
- **Explanation**: Межблочный селектор `.build-investments-track--{cat} .build-investments-row__bonus` имеет более высокую специфичность, чем `.build-investments-row__bonus--actual`, поэтому цвет `--color-text-secondary` никогда не применяется.
- **Impact**: Бонусы текущего билда подсвечиваются тем же ярким цветом ветки, что и оптимального, размывая визуальную иерархию сравнения.
- **Recommendation**: Задавать цветовой модификатор напрямую на `.build-investments-row__bonus--weapon|vitality|spirit` либо уточнить правило через `:not(.build-investments-row__bonus--actual)`.

#### [MEDIUM] Дефекты логики и рендеринга визуализаций (`MatchVerdictPanel`, `MatchTimelineChart`, `CoachingEconomyChart`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C09 UI / UX
- **File & Location**: `app/widgets/match/MatchVerdictPanel.vue:226-233`, `app/widgets/match/MatchTimelineChart.vue:105-113, 541-547`, `app/widgets/coaching/CoachingEconomyChart.vue:464-470`
- **Evidence**:
```ts
// MatchVerdictPanel.vue:226-233: при v0=0, v1=0 -> pct0=0, team1=100%
const total = Math.max(1, v0 + v1)
const pct0 = Math.round((v0 / total) * 100)
return [{ key: 'team0', pct: pct0, tone: 'weapon' }, { key: 'team1', pct: 100 - pct0, tone: 'sapphire' }]

// MatchTimelineChart.vue:105-113: при maxTimeS=1471s -> maxMin=25 -> mapX(1500) > 800 (выход за график)
const maxMin = Math.round(maxTimeS / 60)
for (let m = 0; m <= maxMin; m += 5) { ... mapX(m * 60) ... }
```
- **Explanation**: 1) `splitMeter(0, 0)` рисует 100% полосу Sapphire при счете `0 : 0` (например, `hardCcSeconds === 0` или `bossDamage === 0`). 2) В `MatchTimelineChart` при округлении `maxTimeS` вверх до кратного 5 минутам последняя риска X выходит за правую границу графика и обрезается у края SVG. 3) В обоих SVG-графиках плавающий тултип (`min-width: 196px`) с `left: ${xPct}%` на узких экранах (`< 640px`) уходит за границы `.chronicle-sheet` (`overflow-x: clip`) и обрезается.
- **Impact**: Искаженная визуализация нулевых метрик, обрезанные подписи оси X и нечитаемые тултипы на мобильных экранах.
- **Recommendation**: Возвращать `50/50` muted (или `0/0`) в `splitMeter` при `v0 + v1 <= 0`; итерировать `for (let m = 0; m * 60 <= maxTimeS; m += 5)`; скрывать плавающий тултип ниже `bp-sm` (верхний readout уже виден постоянно) или клампить его позицию.

#### [MEDIUM] Нарушения стандартов аналитического копирайта ADR-0007 (остатки "3 актов", детективных клише и английских подписей)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C08 Project Agreements (`ADR-0007`)
- **File & Location**: `app/pages/match/[id]/index.vue:354, 424, 521`, `app/widgets/build/BuildComparison.vue:126`, `app/widgets/build/BuildInvestments.vue:38`, `app/widgets/threats/ThreatInsights.vue:19-20`, `app/widgets/threats/ThreatEnemyItems.vue:12`, `app/widgets/match/MatchSearchForm.vue:88, 117`, `app/widgets/match/MatchRoster.vue:132, 203`, `shared/analyzer/match-overview.ts:926-929`
- **Evidence**:
  - `match/[id]/index.vue:424`: `"Загружаем досье матча и раскладку по 3 актам..."` (3-актная раскладка отменена `ADR-0007`)
  - `match/[id]/index.vue:521`, `BuildComparison.vue:126`: `"лавка Curiosity Shop"`, `"CURIOSITY SHOP · АРСЕНАЛ"` (смешанный английский)
  - `ThreatInsights.vue:19-20`, `ThreatEnemyItems.vue:12`, `MatchSearchForm.vue:88,117`, `MatchRoster.vue:132,203`, `BuildInvestments.vue:38`, `match/[id]/index.vue:354,363`: `"Детективные выводы по матчу"`, `"ВЫВОДЫ СЛЕДСТВИЯ"`, `"Улики вражеского пика"`, `"Номер дела (ID матча)"`, `"Разобрать дело"`, `"Дело #..."`, `"Герои дела"`, `"Манометры инвестов по веткам"`
  - `match-overview.ts:926-929`: `"Уверенный контроль по всем макро-осям"` / `"Матч без критического провала по одной оси"` (жаргон `"оси"` запрещен `ADR-0007`)
- **Explanation**: Принятый `ADR-0007 §4` требует лаконичной русской аналитической терминологии без смешанных английских подписей, театрально-детективных метафор, `"3 актов"` и `"осей"`.
- **Impact**: Разрыв тональности между обновленным обзором матча и остальными экранами.
- **Recommendation**: Привести перечисленные строки к единой аналитической терминологии (например: `"Загружаем данные матча..."`, `"Матч #..."`, `"ID матча"`, `"Разобрать матч"`, `"Игроки матча"`, `"БИЛД И ЗАКУПКА"`, `"Инвесты по веткам"`, `"Ключевые выводы"`, `"Предметы врагов"`, `"Уверенный контроль по ключевым показателям"`).

#### [MEDIUM] Доменный скелетон "3 актов" внутри `UiState` нарушает изоляцию UI Kit и расходится с версткой ADR-0007 (CLS)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C12 UI Kit Compliance / C09 UI / UX / C08 Project Agreements (`ADR-0007`)
- **File & Location**: `app/components/ui/State.vue:8-9, 31-55, 106-111`
- **Evidence**:
```vue
<div v-if="skeletonVariant === 'overview'" class="ui-state__overview" aria-hidden="true">
  <div class="ui-state__acts"><span v-for="idx in 3" :key="idx" class="ui-state__card" /></div>
  <span class="ui-state__chart" />
  <div class="ui-state__factions">...</div>
</div>
```
- **Explanation**: `UiState` в `app/components/ui/` содержит захардкоженные макеты конкретных страниц (`overview`, `workspace`, `replay`). После `ADR-0007` (когда состав игроков подняли наверх вместо 3 актов) скелетон `overview` рассинхронизировался с реальным DOM. Кроме того, `.ui-state--info` задает `flex-direction: row` без `flex-wrap: wrap` и `min-width: 0` у `.ui-state__body`, что ломает перенос на узких экранах при наличии `#actions`.
- **Impact**: Визуальный сдвиг (CLS) при переходе от скелетона к реальному обзору матча; риск переполнения `kind="info"` на 320-390px.
- **Recommendation**: Добавить слот `#skeleton` в `UiState` и вынести доменные скелетоны в `app/widgets/match/`, согласовав геометрию `overview` с `ADR-0007`; добавить `flex-wrap: wrap` на `.ui-state--info`.

#### [MEDIUM] Дефекты доступности, скролла и краевых состояний в примитивах UI Kit (`UiPopover`, `UiSegmented`, `UiSelect`, `UiMeter`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility / C13 Performance / C12 UI Kit Compliance
- **File & Location**: `app/components/ui/Popover.vue:26-65, 101-143, 221-225`, `app/components/ui/Segmented.vue:24-25, 73-74`, `app/components/ui/Select.vue:107-111`, `app/components/ui/Meter.vue:63-70, 143-152`
- **Evidence**:
  - `Popover.vue:112-115, 134, 221-225`: глобальный `Tab` безусловно закрывает поповер без проверки фокусируемых элементов внутри слота; capture-слушатель `scroll` без `{ passive: true }` и rAF срабатывает даже на внутреннем скролле `.ui-popover__scroll` и оставляет открытый диалог за пределами экрана при прокрутке; `triggerVariant="auto"` не гарантирует `min-height: 24px` (WCAG 2.2 SC 2.5.8 для `UiBadge size="sm"` высотой 22px).
  - `Segmented.vue:73-74`: при отсутствии `idPrefix` генерируется висячий `aria-controls` на несуществующий ID; при несовпадении `model` ни с одной опцией все вкладки получают `tabindex="-1"`, полностью блокируя доступ с клавиатуры.
  - `Select.vue:107-111`: при динамическом опустошении `options` во время открытого меню `(activeIndex + delta + 0) % 0` дает `NaN` в `aria-activedescendant`.
  - `Meter.vue:63-70, 152`: маркеры имеют `:title="marker.label"` при `pointer-events: none` (тултип недостижим), а `marker.pct` не клампится в `0..100`.
- **Impact**: Регрессии клавиатурной доступности, WCAG 2.2 AA и лишний layout thrashing при прокрутке внутри поповеров.
- **Recommendation**: В `Popover.vue` пропускать внутренний скролл, добавить `{ passive: true }` + rAF, закрывать при выходе триггера из viewport, проверять фокусируемые дети перед перехватом `Tab` и задать `min-width/min-height: 24px` для `--auto`. В `Segmented.vue` выставлять `aria-controls` только при заданном `idPrefix` и делать fallback `tabindex="0"` на первую вкладку. В `Select.vue` добавить watcher на `options.length` с клампингом/закрытием. В `Meter.vue` клампить `marker.pct` и убрать неработающий `:title` (либо перенести подпись в `ariaLabel`).

#### [MEDIUM] Дефекты доступности WCAG 2.1/2.2 AA в виджетах (`CoachingDeathMap`, `MatchReplayMap`, `MatchReplayPanel`, `MatchTimelineChart`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility (WCAG 2.1/2.2 AA: SC 2.5.8, SC 2.4.7, SC 1.3.1, SC 2.1.1)
- **File & Location**: `app/widgets/coaching/CoachingDeathMap.vue:81-119`, `app/widgets/match/MatchReplayMap.vue:276-283, 478-485`, `app/widgets/match/MatchReplayPanel.vue:515-517`, `app/widgets/match/MatchTimelineChart.vue:639-668`
- **Evidence**:
  - `CoachingDeathMap.vue:110`: интерактивные точки смертей имеют `r="5.5"` в `viewBox="0 0 240 240"` (при ширине карты 180-240px это цель `8.25-11px` при минимуме WCAG 2.2 SC 2.5.8 `24x24px`).
  - `MatchReplayMap.vue:478-485` и `MatchReplayPanel.vue:515-517`: `opacity: 0.25..0.45` на самом `<button>` глушит контраст `:focus-visible`; в fallback-режиме реплея (`!hasMovementPaths`) кнопка рендерится кликабельной даже без `targetAccountId`.
  - `MatchTimelineChart.vue:639-668, 1130-1152`: 4-колоночная таблица `.gold-sources` сверстана на `<div>`/`<ul>` без `<table>`/`<th scope>`, а ее горизонтальный скролл (`min-width: 400px`) не имеет `tabindex="0"` и `role="region"`.
- **Impact**: Затрудненный выбор точек на сенсорных экранах, потеря видимости клавиатурного фокуса на приглушенных героях и недоступность таблицы источников экономики для скринридеров и клавиатурной прокрутки.
- **Recommendation**: Добавить прозрачный hit-circle `r="14"` внутрь `<g class="coaching-death-map__point">`; вернуть `opacity: 1` на `:focus-visible` (или переносить opacity на внутренний `<img>`) и дизейблить fallback-кнопки без `targetAccountId`; перевести `.gold-sources` на семантическую `<table>` в фокусируемом `role="region"`.

#### [MEDIUM] Пробелы юнит-тестирования: 0% покрытия сервисов/composables и 5 непокрытых модулей `shared/analyzer/*`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C16 Testing
- **File & Location**: `tests/analyzer/`, `tests/utils/`
- **Evidence**:
  - **0% прямых юнит-тестов** для `app/services/deadlock/{api,analytics,catalog,match,orchestrator}.ts`, `app/composables/{useMatchAnalysis,useRecentMatches,useSemanticIconsFallback}.ts` и 12 из 15 экспортов `app/utils/formatters.ts` (где были найдены все 4 подтвержденных дефекта сервисного слоя).
  - **5 из 22 модулей `shared/analyzer/`** не имеют собственных тест-файлов: `item-reasons.ts` (0 прямых импортов в тестах), `candidate-pool.ts`, `coaching-laning.ts`, `coaching-combat.ts`, `item-tags.ts` (а также `shared/utils/hero-fallback.ts`).
  - Отсутствуют регрессионные тесты на полный 2v2 свап линий, инвариантность `shrunkSe`, монотонность `computeItemFlowDelta`, краевые точки `buildEconomyCurve`, `statType === 4`, `teamKills === 0` и ключи `Object.prototype`.
- **Impact**: Высокий риск повторных регрессий в сетевой обработке ошибок, ClickHouse-защите, гонках отмен и математических оценщиках.
- **Recommendation**: Добавить модульные тесты для `api.ts`, `analytics.ts`, `useMatchAnalysis.ts`, `useSemanticIconsFallback.ts`, `candidate-pool.ts`, `coaching-laning.ts`, `coaching-combat.ts`, `item-reasons.ts`, `item-tags.ts` и регрессионные кейсы на каждый исправляемый дефект.

#### [MEDIUM] Монолитный бандл маршрута `/match/[id]` (`532 KB`) и `local-assets.json` (`40 KB`) в чанке главной страницы
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C13 Performance (Bundle Size / Code Splitting)
- **File & Location**: `app/pages/match/[id]/index.vue:440-585`, `app/pages/index.vue:3`, `.output/public/_nuxt/DbaRB3dR.js` (`532 KB`), `.output/public/_nuxt/CXshIUw1.js` (`53.5 KB`)
- **Evidence**:
  - `.output/public/_nuxt/DbaRB3dR.js`: **532 KB** - синхронно включает все 17+ виджетов обзора, реплея, коучинга, билда и угроз + `deadlock_api_client` + `axios` в одном чанке независимо от того, открыт обзор матча или досье конкретного игрока.
  - `.output/public/_nuxt/CXshIUw1.js`: **53.5 KB** - импорт `resolveHeroCardImage` на главной странице `app/pages/index.vue:3` подтягивает весь 40 KB манифест `shared/generated/local-assets.json` ради 4 статичных портретов героев.
- **Impact**: Увеличенное время загрузки и парсинга JS на холодном старте главной страницы и при открытии обзора матча (когда виджеты досье/вкладок еще не нужны).
- **Recommendation**: Использовать префикс `Lazy*` в Nuxt 4 для неактивных веток/вкладок на `/match/[id]` (`LazyMatchReplayPanel`, `LazyMatchScoreboard`, `LazyCoachingOverview`, `LazyBuildComparison`, `LazyBuildInvestments`, `LazyThreatProfile`, `LazyThreatInsights`, `LazyThreatEnemyItems`), а для 4 статичных карточек на `/` указывать локальные пути `/game-assets/heroes/...` напрямую.

---

### Low

#### [LOW] Краевые дефекты логики и форматирования в `shared/analyzer/*`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C08 Project Agreements (`ADR-0004`)
- **File & Location**: `shared/analyzer/match-ratings.ts:1044-1045, 1076-1085`, `shared/analyzer/match-overview.ts:822`, `shared/analyzer/purchase-order.ts:126-128, 363-370`, `shared/analyzer/advice.ts:754-764`, `shared/analyzer/ranks.ts:54-65`, `shared/analyzer/match-normalizer.ts:838-850`
- **Evidence**:
  - `match-ratings.ts:1081-1084`: `formatLaningDeficitReason` в фоллбэке может вывести положительный `laneDiffAt9m` (`+100 душ`) в списке негативных причин (когда просадку вызвали Guardian/денай); строки `1045` и `match-overview.ts:822` не используют `formatCountRu` (`"2 быстрых смертей"`, `"+4 поздних смертей"`).
  - `purchase-order.ts:126-128, 363-370`: вычисленный `earlyMatches` из `baselineStats` отбрасывается в `scoreLaneBridgeItem`, если `col0Reached === 0` (`pickScore = 0.2`).
  - `advice.ts:754-764`: при `teamKills === 0` выдает совет `"Низкое участие в файтах (0% KP)"`, хотя `coaching-combat.ts:193` явно защищен проверкой `teamKills > 0`.
  - `ranks.ts:54-65` и `match-normalizer.ts:839-846`: отсутствуют проверки `Number.isFinite(...)` (`resolveBadgeInfo(NaN)` -> `'Tier NaN'`).
- **Impact**: Мелкие краевые артефакты в редких матчах и при некорректных входных числах.
- **Recommendation**: Добавить `deniesZ`/`guardianOutcome` в `formatLaningDeficitReason` и `formatCountRu` для склонений; передать знаменатель `maxBaselineMatches` в `scoreLaneBridgeItem`; пробросить `teamKills` в `advice.ts`; добавить `Number.isFinite` в `ranks.ts` и `resolvePathBounds`.

#### [LOW] Остаточные нарушения типографики и усечения текста по ADR-0007
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C08 Project Agreements (`ADR-0007`) / C09 UI / UX / C10 BEM / SCSS
- **File & Location**: `app/widgets/build/BuildItemCard.vue:321-325`, `app/widgets/build/BuildComparison.vue:489-497`, `app/widgets/match/MatchRoster.vue:710-714`, `app/widgets/match/MatchVerdictPanel.vue:343-346`, `app/widgets/match/MatchTimelineChart.vue:616-626`, `app/widgets/coaching/CoachingDeathMap.vue:320-328`
- **Evidence**:
  - `--font-display` (`Oswald`) используется на `12-14px` вне `h1`/`h2`/KPI в `BuildItemCard.vue:322`, `BuildComparison.vue:492` (где также перебивает `@include tabular-nums`) и `MatchRoster.vue:711`.
  - Усеченные через `@include truncate` поля в `MatchVerdictPanel.vue:343-346`, `MatchTimelineChart.vue:616-626`, `MatchRoster.vue:274`, `MatchScoreboard.vue:416`, `MatchReplayTabs.vue:433`, `ThreatProfile.vue:284` не имеют `:title` с полным текстом.
  - В `CoachingDeathMap.vue:320-328` `text-overflow: ellipsis` применен к `display: flex`, где троеточие не работает.
- **Impact**: Снижение читаемости мелкого `Oswald` и невозможность увидеть обрезанный текст по наведению.
- **Recommendation**: Перевести мелкие подписи на `--font-mono`/`--font-sans`, добавить `:title` на усекаемые поля и перенести `@include truncate` на блочные/строчные текстовые узлы в `CoachingDeathMap.vue`.

#### [LOW] Неэкранированная интерполяция fallback-URL в CSS `url(...)` и незащищенный повторный `@error`
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C14 Security / C04 Code Quality
- **File & Location**: `app/components/SoulIcon.vue:24-33`, `app/components/TeamLogo.vue:35-44`, `app/components/CategoryIcon.vue:43-50`
- **Evidence**:
```ts
const url = `url("${src.value}")`
```
- **Explanation**: `src.value` (при fallback приходит из внешнего API) интерполируется в CSS `url(...)` без проверки схемы (`https://` или `/`) и экранирования кавычек. В `CategoryIcon.vue` повторный `@error` при падении CDN-фоллбэка оставляет битый `<img>` в DOM.
- **Impact**: Слабая защита в глубину от некорректных URL из API; сломанная иконка при офлайн-падении CDN.
- **Recommendation**: Валидировать/экранировать URL через общий хелпер и отслеживать `fallbackFailed` в `CategoryIcon.vue`.

#### [LOW] `UiInput` теряет внешний `describedBy` при наличии `error` и не пробрасывает `$attrs` на `<input>`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility / C12 UI Kit Compliance
- **File & Location**: `app/components/ui/Input.vue:40-44, 48-80`
- **Evidence**:
```ts
const ariaDescribedBy = computed(() => (props.error ? errorId.value : props.describedBy))
```
- **Explanation**: При одновременной передаче `error` и `describedBy` теряется связь с внешним описанием; отсутствие `defineOptions({ inheritAttrs: false })` отправляет нативные атрибуты/события (`@blur`, `name`, `maxlength`, `required`) на обертку `<div>` вместо `<input>`.
- **Impact**: Потеря контекста подсказок поля для скринридеров и неожиданное поведение при передаче стандартных атрибутов инпута.
- **Recommendation**: Объединять ID через пробел (`[props.error ? errorId.value : null, props.describedBy].filter(Boolean).join(' ')`) и пробрасывать non-class/style `$attrs` на `<input>`.

#### [LOW] `scripts/sync-assets.ts` перезаписывает `local-assets.json` неполным манифестом при частичном сбое
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C03 Regression / C04 Code Quality
- **File & Location**: `scripts/sync-assets.ts:42-45, 328-365`
- **Evidence**:
```ts
await writeFile(MANIFEST_PATH, `${JSON.stringify(sortedManifest, null, 2)}\n`, 'utf8')
if (failed > 0)
  process.exitCode = 1
```
- **Explanation**: При `failed > 0` скрипт сначала затирает `shared/generated/local-assets.json` усеченным манифестом без нескачавшихся ассетов, и только потом выставляет `exitCode = 1`. Также на строке 42 читается `NUXT_DEADLOCK_API_BASE` без fallback на `NUXT_PUBLIC_DEADLOCK_API_BASE`.
- **Impact**: Сетевой сбой при запуске `pnpm assets:sync --force` удаляет рабочие записи из закоммиченного манифеста.
- **Recommendation**: Не перезаписывать `MANIFEST_PATH` при `failed > 0` (либо сохранять существующие записи для файлов на диске).

#### [LOW] Асимметричный отступ `.chronicle-sheet` на ширинах `820px..1310px` при классическом скроллбаре
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C09 UI / UX / C10 BEM / SCSS
- **File & Location**: `app/assets/scss/_objects.scss:14-23`
- **Evidence**:
```scss
@include bp-md {
  padding-left: calc(100vw - 100%);
}
```
- **Explanation**: На браузерах с не-оверлейным скроллбаром при ширине `820px..1310px` (где `.container` занимает 100%) скроллбар добавляет лишний отступ только слева.
- **Impact**: Заметный сдвиг контента вправо на средних десктопных окнах.
- **Recommendation**: Заменить компенсацию на `scrollbar-gutter: stable` на `html` в `_base.scss` или ограничить ее медиа-запросом шире `--container-max`.

#### [LOW] Мертвый код, 23 неиспользуемых токена/алиаса и ручной бейдж `.build-budget`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C11 Design Tokens / C12 UI Kit Compliance
- **File & Location**: `app/assets/scss/_tokens.scss`, `app/assets/scss/_mixins.scss:63-65`, `app/widgets/match/MatchVerdictPanel.vue:50-53`, `app/widgets/build/BuildComparison.vue:262-265`, `app/components/ui/Segmented.vue:173`, `app/components/ui/Input.vue:114`, `app/components/ui/Meter.vue:138-139`
- **Evidence**:
  - 23 неиспользуемых CSS-токена в `_tokens.scss` (включая точные дубликаты `--color-team-amber-bright`, `--color-status-good-light`, `--color-status-danger-light`, `--shadow-card`) и неиспользуемый `@mixin dossier-surface`.
  - Недостижимые ветки `economy` и fallback в `MatchVerdictPanel.vue:50-53, 65-69` (заблокированы `canFocusCause`).
  - Ручной бейдж `.build-budget` в `BuildComparison.vue:262-265, 407-421` вместо `<UiBadge variant="tag" tone="soul">`.
  - Сырые `rgb(0 0 0 / 18%..35%)` оверлеи в UI Kit (`Segmented.vue`, `Input.vue`, `Meter.vue`, `CategoryIcon.vue`).
- **Impact**: Усложнение выбора канонических токенов и мелкое дублирование UI-примитивов.
- **Recommendation**: Подчистить неиспользуемые токены/миксин и мертвые ветки `focusForCause`, заменить `.build-budget` на `UiBadge`, вынести единый scrim-токен для полупрозрачных наложений.

#### [LOW] Когнитивная сложность (> 15), дублирование логики и микро-оптимизации рендеринга/CPU
- **Finding Type**: Improvement Suggestion
- **Confidence**: High
- **Category**: C05 Cognitive Complexity / C06 Algorithmic Complexity / C07 DRY / KISS / SOLID / C13 Performance
- **File & Location**: `shared/analyzer/optimizer.ts:989-1106`, `shared/analyzer/coaching.ts:1092-1214`, `shared/analyzer/upgrade-chains.ts:13-65`, `shared/analyzer/coaching-laning.ts:210-248`, `shared/analyzer/recommend-build.ts:297-621`, `app/widgets/match/MatchTimelineChart.vue`, `app/widgets/coaching/CoachingEconomyChart.vue`, `shared/analyzer/match-ratings.ts:440-446`, `app/components/ui/State.vue:187`, `app/services/deadlock/concurrency.ts:98-117`
- **Evidence**:
  - AST-замер Cognitive Complexity > 15 (при чистой вложенности `<= 3`): `runBuildOptimizer` (`22`, 118L), `buildPositioningSection` (`21`, 123L), `buildUpgradeGraph` (`21`), `resolveGuardianOutcome` (`20`), `addObjectiveAndMidBossCauses` (`19`), `extractAllPlayerMetrics` (`17`, 128L), `computeItemChurn` (`17`), `samplePlayerSnapshot` (`17`), плюс `analyzeMatchBuild` (`325L`) и `computeMatchPlayerRatings` (`180L`).
  - Дублирование: два практически идентичных SVG delta-графика (`MatchTimelineChart.vue` 1208L и `CoachingEconomyChart.vue` 817L), 3 реализации интерполяции снепшотов, расходящийся кламп миникарты (радиальный `0.455` в `match-normalizer.ts`/`match-interactions.ts` vs квадратный `[0.04, 0.96]` в `coaching.ts`).
  - Избыточные вычисления/repaint: `computeEffectiveLaneMap` сканирует `damageMatrix` 12 раз вместо 1; `computeMatchPlayerRatings` заново копирует и сортирует лобби-массивы ~504 раза; `UiState` анимирует `background-position` (main-thread repaint) вместо `opacity`/`transform`; `CancellableInFlightMap.detach` вызывает `controller.abort()` даже после штатного завершения промиса.
- **Impact**: Повышенная стоимость сопровождения и мелкий оверхед на main thread при загрузке и переключении игроков.
- **Recommendation**: При плановых правках вынести общую геометрию/scrubber SVG-графиков, единую проекцию миникарты и предрасчет лобби-медиан; перевести шиммер `UiState` на compositor-only анимацию; добавить флаг `settled` в `CancellableInFlightMap`.

---

### Informational

#### [INFORMATIONAL] Документация проекта: отсутствуют `docs/ai/architecture.md` / `conventions.md` и устаревшие упоминания двух тем в `docs/design-system.md`
- **Finding Type**: Informational
- **Confidence**: High
- **Category**: C08 Project Agreements
- **File & Location**: `docs/design-system.md:45, 77`, `docs/ai/`
- **Evidence**: `docs/design-system.md` одновременно утверждает `"Единая темная палитра Noir"` (строка 31) и дважды ссылается на `"в обеих темах"` (строки 45, 77), хотя `ADR-0006` остается в статусе `proposed`, а в рантайме присутствует только темная тема `noir`. Архитектурные правила консолидированы в `AGENTS.md`, тогда как `docs/ai/architecture.md` и `docs/ai/conventions.md` не созданы.
- **Explanation**: Незначительный дрейф сопроводительной документации после отказа от светлой темы.
- **Impact**: Может сбить с толку при будущих изменениях дизайна.
- **Recommendation**: Убрать упоминания `"в обеих темах"` из `docs/design-system.md` и при необходимости обновить статус `ADR-0006` / `ADR-0003` (только по решению инженера).

#### [INFORMATIONAL] Отсутствие `teamDebias: true` для `playerDamagePerMin` / `damagePerSoul` в `computeCombatPillarZ`
- **Finding Type**: Assumption
- **Confidence**: Medium
- **Category**: C08 Project Agreements (`ADR-0001`)
- **File & Location**: `shared/analyzer/match-ratings.ts:703-726`
- **Evidence**:
```ts
const dmgZ = computeBlendedZ({
  value: row.metrics.playerDamagePerMin,
  lobbyValues: allRows.map(r => r.metrics.playerDamagePerMin),
  teamValues: teamRows.map(r => r.metrics.playerDamagePerMin), // передается, но teamDebias не задан (default: false)
```
- **Explanation**: `computeCombatPillarZ` вычисляет и передает `teamValues` в `computeBlendedZ` для `dmgZ` и `dpsZ`, но не включает `teamDebias: true` (в отличие от `economy`, `objectives` и `survival`). Требуется подтвердить, было ли исключение `teamDebias` для боевого урона осознанным калибровочным решением или упущением относительно `ADR-0001` ("Outcome-sensitive metrics MUST blend match-wide (55%) and within-team (45%)").
- **Impact**: В односторонних стомпах керри проигравшей команды сравнивается по урону только с общим лобби/нормой героя, без дебайасинга внутри команды; при этом `teamValues` аллоцируется впустую.
- **Recommendation**: Подтвердить желаемую модель для `dmgZ`/`dpsZ` - либо добавить `teamDebias: true`, либо убрать неиспользуемый аргумент `teamValues`.

---

## Подтвержденные чистые области (Verified Clean Areas)

- **Границы архитектуры и чистота слоев (`C01`, `C08`)**: 0 импортов `vue`/`nuxt`/`h3`/`app/`/`deadlock_api_client` в `shared/`; 0 импортов `services/` или доменной логики в `app/components/ui/`; `server/` полностью удален по `ADR-0005`.
- **Безопасность браузерного клиента и CORS (`C14`, `ADR-0005`)**: 0 вхождений `v-html`/`innerHTML`, 0 зашитых API-ключей в клиентском коде, только CORS-safelisted заголовок `Accept: application/json`, строгий allowlist `/^\d{5,14}$/` в `useRecentMatches`, защита от path traversal в `scripts/sync-assets.ts`.
- **Инфраструктура кеширования и конкурентности (`C06`, `ADR-0002`)**: `BoundedTtlCache` (O(1) LRU + очистка просроченных до вытеснения), `withClickhouseSlot` с прямой передачей слота (`MAX_CONCURRENT_CLICKHOUSE = 3`), отсутствие window/rank-расширения при `hadOverloadFailure`, отказ от подмены `teammateHealingPerMin` на `player_healing_per_min`.
- **Ключевые математические инварианты `ADR-0004`**: обрезка пост-матчевого таймера смерти `Math.max(0, match.durationS - gameTimeS)` консистентна во всех 3 модулях (`match-ratings`, `match-overview`, `coaching`); медиана ранга `computeMedianBadge` работает в непрерывном base-6 пространстве; NPMI и `BigInt`-конфликты в `optimizer.ts` защищены от `NaN`; двухвыборочный z-тест в `evaluateSingleItemImbue`; нулевой копирайт `"Руинер"` в пользовательском UI.
- **ITCSS, каскадные слои, BEM, контраст базовой палитры (`C10`, `C11`, `C15`)**: строгий порядок слоев в `main.scss`, 0 `!important` вне `_utilities.scss`, 0 двойных BEM-элементов (`__a__b`), 0 вложенности `> 3`, 0 `4px double`, 0 сырых `px` `font-size`, валидная компенсация `teamsapphire.webp` в `TeamLogo.vue`, локальные WOFF2 шрифты с калиброванными fallback-метриками, все базовые текстовые и штамповые пары палитры `noir` проходят WCAG 2.1 AA (`>= 4.68:1` / `>= 6.48:1`).
- **Очистка ресурсов в Vue 3.5 (`C13`)**: все таймеры (`MatchReplayPanel`), `ResizeObserver` (`CoachingOverview`), `AbortController` (`match/[id]/index.vue`, `useMatchAnalysis`) и слушатели `document`/`window` (`Popover`, `Select` через `onWatcherCleanup`) корректно освобождаются.
