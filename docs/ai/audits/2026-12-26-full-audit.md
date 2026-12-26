# Комплексный аудит проекта `lock+` (профиль `full`, `C01`-`C16`)

## 1. Метаданные аудита и стек проекта

- **Цель аудита**: полный проект `lock+`
- **Дата**: `2026-12-26`
- **Профиль / критерии**: `full` (`C01`-`C16`) + встроенные статические анализаторы
- **Примененные skills**: `engineering-audit`, `nuxt`, `vue`, `typescript-engineering`, `scss-bem-design-systems`, `accessibility-wcag`, `web-performance`, `vitest`, `vite`
- **Обнаруженный стек** (`package.json`, `nuxt.config.ts`, `tsconfig.json`, `eslint.config.ts`, `stylelint.config.ts`, `vitest.config.ts`):
  - Nuxt `^4.7.1` (Nitro, SSR), Vue `^3.5.48`, Vue Router `^5.7.6`, TypeScript `^6.0.0` (`strict: true`), Sass `^2.2.0`
  - UI/данные: `@lucide/vue` `^1.94.0`, `deadlock_api_client` (`github:deadlock-api/openapi-clients#path:/typescript`)
  - Инструменты качества: ESLint `^10.17.0` (`@antfu/eslint-config` `^10.0.0`, `eslint-plugin-sonarjs` `^4.2.3`, `eslint-plugin-vuejs-accessibility` `^2.4.1`, `eslint-plugin-slop` `^0.1.3`), Stylelint `^18.2.0`, Vitest `^5.1.2`, `vue-tsc` `^3.4.3`
  - Бэкенд-манифесты `go.mod` / `build.gradle.kts` отсутствуют (TypeScript/Nuxt full-stack проект).
- **Документация проекта**:
  - Найдены `AGENTS.md` и `docs/analytics-upgrade-plan.md`.
  - Каталог `docs/ai/` (`architecture.md`, `conventions.md`, `decisions.md`) на момент аудита отсутствовал.

### Результаты статических анализаторов

| Команда | Статус | Детали |
| --- | --- | --- |
| `pnpm typecheck` (`nuxt typecheck`) | PASS (exit 0) | 0 ошибок (4.99s) |
| `pnpm lint` (`eslint .`) | PASS с предупреждениями (exit 0) | 0 ошибок, **8 warnings** (`sonarjs/cognitive-complexity`) |
| `pnpm lint:styles` (`stylelint "app/**/*.{scss,vue}"`) | PASS (exit 0) | 0 ошибок, 0 предупреждений |
| `pnpm test` (`vitest run`) | PASS (exit 0) | 9 файлов, 41 тест passed (583ms) |

---

## 2. Executive Summary

| Severity | Всего | Confirmed Defect | Potential Risk | Assumption | Improvement Suggestion |
| --- | :---: | :---: | :---: | :---: | :---: |
| **Critical** | 0 | 0 | 0 | 0 | 0 |
| **High** | 3 | 3 | 0 | 0 | 0 |
| **Medium** | 8 | 7 | 1 | 0 | 0 |
| **Low** | 5 | 2 | 2 | 0 | 1 |
| **Итого** | **16** | **12** | **3** | **0** | **1** |

**Главные приоритеты (High):**
1. Искажение экономических и лайнинг-бенчмарков в коучинге на коротких и длинных матчах из-за запроса `playerPerformanceCurve` с `resolution: 10` (проценты длительности среднего матча) и деления на длительность текущего матча.
2. Взаимная отмена запросов разных пользователей (HTTP `499`) при совпадении ключа в `inFlightScopedStats`, так как общий промис привязан к `AbortSignal` первого клиента.
3. Нарушение WCAG/WAI-ARIA в интерактивных SVG-графиках (`role="button"` внутри `role="img"`, скрывающем дочерние элементы для скринридеров) и отсутствие видимого фокуса в `EconomyCurveChart`.

---

## 3. Найденные проблемы

### High

#### [HIGH] Искажение бенчмарков экономики и лайнинга из-за смешения относительных процентов (`resolution: 10`) и абсолютного времени матча
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C04 Code Quality
- **File & Location**: `server/utils/deadlock-client.ts:1076-1084`, `shared/analyzer/coaching.ts:188-194, 228-250, 323-330, 523`
- **Evidence**:
  - OpenAPI-схема `deadlock_api_client` (`node_modules/deadlock_api_client/dist/models/player-performance-curve-point.d.ts:74`): `If resolution (default 10) is > 0, this is a percentage (0, 10, ..., 100). If resolution is 0, this is the match time in seconds.`
  - `server/utils/deadlock-client.ts:1079` запрашивает `playerPerformanceCurve` с `resolution: 10` без фильтрации по длительности матча.
  - `shared/analyzer/coaching.ts:326-329`: `const endBench = interpolateCurvePoint(curve, 100); const benchSoulsPerMin = endBench ? Math.round(endBench.netWorthAvg / durationMin) : null`
  - `shared/analyzer/coaching.ts:188-194`: `const pctAt9m = match.durationS > 0 ? clamp((LANE_PHASE_CUTOFF_S / match.durationS) * 100, 10, 100) : 30; const bench9m = interpolateCurvePoint(curve, pctAt9m)`
  - `shared/analyzer/coaching.ts:523`: `const endBench = interpolateCurvePoint(curve, 100)` (`benchDeaths` в `buildPositioningSection`).
- **Explanation**: `endBench.netWorthAvg` представляет собой средний нетворс в конце матча средней длительности (~30-35 мин), а не в конце матча длительностью `match.durationS`. Деление этого числа на `durationMin` текущего матча и проекция фиксированной отметки `9:00` в процент от `match.durationS` систематически смещают бенчмарк.
- **Impact**: В коротком матче (~18 мин) `benchSoulsPerMin` завышается почти вдвое (~2 000+ душ/мин), `netWorthZScore` падает в ложное отставание (например, `-2.8σ`), а норма к `9:00` берется из 50% среднего матча (~16-й минуты). В длинном матче (45+ мин) возникает обратная ошибка: слабый фарм отображается как опережение нормы ранга.
- **Recommendation**: Переключить запрос `playerPerformanceCurve` на `resolution: 0` (абсолютные секунды матча), передавая и интерполируя `gameTimeS` напрямую для `540s` (9:00), каждого снэпшота `snap.timeStampS` и финальной точки `match.durationS`.

#### [HIGH] Взаимная отмена запросов разных клиентов из-за привязки `inFlightScopedStats` к `AbortSignal` первого запроса
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C04 Code Quality
- **File & Location**: `server/utils/deadlock-client.ts:1196-1231`, `server/api/match/[id]/analyze.get.ts:96-103, 171-174`
- **Evidence**:
  ```ts
  const existing = inFlightScopedStats.get(cacheKey)
  if (existing) {
    return existing
  }
  const promise = withClickhouseSlot(async () => {
    // ...
    clients.analytics.itemStats({ /* ... */ }, { signal })
  }, signal)
    .catch((err: unknown) => {
      if (isAbortError(err))
        throw err
      return [] as ItemStatEntry[]
    })
  ```
- **Explanation**: Когда запрос B присоединяется к уже идущему `inFlightScopedStats` промису запроса A, оба ожидают один и тот же `Promise`, привязанный к `AbortSignal` клиента A. Если клиент A закрывает вкладку или переключает героя, `controller.abort()` отменяет upstream-запрос, `catch` пробрасывает `AbortError`, и `analyze.get.ts:171-174` возвращает активному клиенту B ошибку `499 Client Closed Request`.
- **Impact**: При параллельной работе двух пользователей или двух вкладок с одинаковым героем/матчапом отмена навигации у одного клиента срывает анализ у другого.
- **Recommendation**: Разделить жизненный цикл общего upstream-промиса и отмену конкретного HTTP-запроса: выполнять сам кэшируемый запрос без индивидуального `signal` (или с reference-counted отменой при отключении всех подписчиков), а отмену конкретного клиента обрабатывать через `Promise.race` с его `AbortSignal`.

#### [HIGH] Интерактивные элементы `role="button"` внутри `<svg role="img">` и отсутствие видимого фокуса в `EconomyCurveChart`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility
- **File & Location**: `app/components/DeathMapPlot.vue:40-56`, `app/components/EconomyCurveChart.vue:176-280, 417-421`
- **Evidence**:
  - `app/components/DeathMapPlot.vue:40-50`: `<svg role="img" ...><g tabindex="0" role="button" ...>`
  - `app/components/EconomyCurveChart.vue:199-277`: `<svg role="img" ...><circle class="delta-chart__hit" role="button" tabindex="0" ... />`
  - `app/components/EconomyCurveChart.vue:417-421`: `&__hit { fill: transparent; cursor: pointer; outline: none; }` (нет `:focus-visible` стиля) и отсутствие `aria-live="polite"` у `.delta-chart__readout`.
- **Explanation**: По спецификации WAI-ARIA 1.2 роль `img` имеет `childrenPresentational: true`, из-за чего скринридеры подавляют семантику всех дочерних элементов (включая `role="button"`). В `EconomyCurveChart.vue` дополнительно снят браузерный `outline` на `.delta-chart__hit` без альтернативного индикатора `:focus-visible` (нарушение WCAG 2.4.7 Focus Visible), а смена активной точки не объявляется через `aria-live`.
- **Impact**: Пользователи скринридеров не могут взаимодействовать с точками на карте смертей и графике экономики; пользователи клавиатуры не видят, какая точка графика в фокусе.
- **Recommendation**: Заменить `role="img"` на `role="group"` (или вынести `role="region"` с `aria-label` на контейнер), добавить явное кольцо фокуса `:focus-visible` на `.delta-chart__hit` / `.delta-chart__dot` в `EconomyCurveChart.vue` и `aria-live="polite"` на `.delta-chart__readout`.

---

### Medium

#### [MEDIUM] Потеря истории недавних матчей из-за несинхронизированных локальных `ref` в `useRecentMatches`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C03 Regression
- **File & Location**: `app/composables/useRecentMatches.ts:4-47`, `app/pages/match/[id]/index.vue:10-17`, `app/components/MatchSearchForm.vue:17, 45`
- **Evidence**:
  ```ts
  export function useRecentMatches() {
    const recentMatches = ref<string[]>([])
    // ...
    function record(matchId: string) {
      const next = [
        matchId,
        ...recentMatches.value.filter(id => id !== matchId),
      ].slice(0, MAX_RECENT)
      // ...
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    }
    onMounted(load)
  }
  ```
- **Explanation**: Каждый вызов `useRecentMatches()` создает отдельный локальный `ref`. На странице `/match/:id` дочерний `MatchSearchForm` монтируется раньше родительского `match/[id]/index.vue` и загружает из `localStorage` старый список до того, как родитель вызовет `record(matchIdParam)`. При последующем поиске нового матча через форму в шапке `MatchSearchForm` перезаписывает `localStorage` на основе устаревшего массива, стирая текущий матч.
- **Impact**: Матч, открытый по прямой ссылке, бесследно исчезает из "Недавние матчи" сразу после ввода другого Match ID в форме поиска.
- **Recommendation**: Хранить список в общем `useState<string[]>('recent-matches', () => [])` и перечитывать актуальное значение из `localStorage` в `record()` перед слиянием (либо синхронизировать оба экземпляра через `useState`).

#### [MEDIUM] Высокая когнитивная сложность в модулях анализатора (8 предупреждений ESLint `sonarjs/cognitive-complexity`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C05 Cognitive Complexity
- **File & Location**: `shared/analyzer/recommend-build.ts:275, 443, 699, 1188, 1252, 1476`, `shared/analyzer/purchase-order.ts:137`, `server/api/match/[id]/analyze.get.ts:62`
- **Evidence**: Вывод `pnpm lint`:
  - `shared/analyzer/recommend-build.ts:443` (`buildCandidatePool`): **107** (лимит 15)
  - `shared/analyzer/purchase-order.ts:137` (`buildPurchaseOrder`): **95** (лимит 15)
  - `shared/analyzer/recommend-build.ts:1476` (`buildInsights`): **77** (лимит 15)
  - `shared/analyzer/recommend-build.ts:699` (`analyzeMatchBuild`): **46** (лимит 15)
  - `shared/analyzer/recommend-build.ts:1252` (`evaluateActualBuild`): **25** (лимит 15)
  - `shared/analyzer/recommend-build.ts:275` (`computeEmpiricalCategoryShare`): **24** (лимит 15)
  - `shared/analyzer/recommend-build.ts:1188` (`buildStatisticalProofReason`): **18** (лимит 15)
  - `server/api/match/[id]/analyze.get.ts:62`: **16** (лимит 15)
- **Explanation**: В `eslint.config.ts:41-51` правило `sonarjs/cognitive-complexity` для этих файлов понижено до `warn`, однако три ключевые функции превышают порог в 5-7 раз (`77`, `95`, `107`), объединяя скоринг, фильтрацию, квотирование, топологическую сортировку и генерацию текстов в монолитных телах по 220-350 строк.
- **Impact**: Повышенный риск регрессий при добавлении Stage 4 (`What-If Sandbox`) и калибровке формул; сложно тестировать и переиспользовать отдельные этапы пайплайна.
- **Recommendation**: Поэтапно декомпозировать `buildCandidatePool`, `buildPurchaseOrder` и `buildInsights` на когезивные чистые хелперы (по образцу уже декомпозированных `optimizer.ts` и `threat-profile.ts`) и вернуть `sonarjs/cognitive-complexity` в `error`.

#### [MEDIUM] Невалидная разметка `<dl>` внутри `<button>` и избыточный `aria-live="polite"` на всем `.workspace`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility
- **File & Location**: `app/components/MatchRoster.vue:163-219`, `app/pages/match/[id]/index.vue:365-371`
- **Evidence**:
  - `app/components/MatchRoster.vue:163-219`: `<button type="button" class="player-card"> ... <dl class="player-card__stats"><div class="player-card__stat"><dt class="sr-only">K/D/A</dt><dd>...</dd></div></dl></button>`
  - `app/pages/match/[id]/index.vue:365-370`: `<div v-else-if="roster" class="workspace" aria-live="polite" :aria-busy="analysisLoading">`
- **Explanation**: По HTML Living Standard внутри `<button>` допустим только phrasing content (`<span>`, `<img>`, и т.д.), а `<dl>`/`<div>`/`<dt>`/`<dd>` являются flow content. Одновременно `aria-live="polite"` на корневом `.workspace` оборачивает весь интерфейс разбора (включая `MatchRoster`, вкладки, `BuildComparison`, `CoachingOverview` и `ThreatProfileCard`), хотя `UiState.vue:24` уже объявляет собственный `aria-live="polite"` для состояний загрузки и `role="alert"` для ошибок.
- **Impact**: Невалидный HTML внутри `<button>` ухудшает вычисление accessible name и несет риск расхождений при SSR-гидратации; `aria-live="polite"` на `.workspace` заставляет скринридер зачитывать огромные блоки текста при каждом переключении вкладки или режима группировки.
- **Recommendation**: Заменить `<dl>/<div>/<dt>/<dd>` внутри `.player-card` на `<span>`-структуру (сохранив `.sr-only` подписи) и убрать `aria-live="polite"` с `.workspace`.

#### [MEDIUM] Последовательный SSR-водопад на `/match/:id?player=...` и отсутствие in-flight дедупликации каталога/матча
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C13 Performance / C02 Consistency
- **File & Location**: `app/pages/match/[id]/index.vue:20-26, 181-202`, `server/utils/deadlock-client.ts:449, 628, 823`
- **Evidence**:
  - `app/pages/match/[id]/index.vue:20-26`: `await useFetch('/api/match/...')` завершается до того, как в строках `181-193` стартует `await useAsyncData(...)` для `/api/match/:id/analyze`.
  - В `deadlock-client.ts` есть `inFlightHeroAnalytics` и `inFlightScopedStats`, но отсутствуют `inFlightCatalog` (9 параллельных API-вызовов в `fetchDeadlockCatalog()`), `inFlightMatches` (`fetchNormalizedMatch`) и `inFlightIcons` (`fetchDeadlockIcons`), а в `analyze.get.ts` нет `inFlightAnalysis`.
- **Explanation**: На холодной SSR-загрузке прямой ссылки с `?player=` запросы ростера и анализа идут последовательно, а отсутствие дедупликации каталога и матча на сервере создает риск дублирующей нагрузки при параллельных запросах.
- **Impact**: Увеличенный TTFB/LCP на прямых ссылках `/match/:id?player=...` и риск `429`/`503` от Deadlock API при конкурентных холодных запросах.
- **Recommendation**: Добавить `inFlight`-дедупликацию в `fetchDeadlockCatalog`, `fetchNormalizedMatch`, `fetchDeadlockIcons` и `analyze.get.ts`, а в `app/pages/match/[id]/index.vue` запускать `useFetch` ростера и первичный `useAsyncData` анализа параллельно через `Promise.all`, если `selectedAccountId` уже есть в URL.

#### [MEDIUM] `UiPopover`: отсутствие закрытия при уходе фокуса и постоянные глобальные слушатели на `document` для каждой карточки
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility / C13 Performance
- **File & Location**: `app/components/ui/Popover.vue:24-47, 50-71`
- **Evidence**:
  ```ts
  onMounted(() => {
    document.addEventListener('click', onDocumentClick)
    document.addEventListener('keydown', onKeydown)
  })
  ```
  На странице разбора монтируется ~24-28 экземпляров `ItemCard` (рекомендуемый билд + фактический билд + пропущенные предметы), каждый из которых содержит `UiPopover`.
- **Explanation**: Даже когда все поповеры закрыты, на `document` висит ~50+ глобальных обработчиков `click` и `keydown`. Кроме того, при открытии поповера с клавиатуры переход `Tab` к следующему элементу не закрывает открытый `role="dialog"` (нет обработчика `focusout`), а закрытие по `Escape` не возвращает фокус на кнопку-триггер, если фокус был внутри.
- **Impact**: Открытый поповер перекрывает соседние карточки при навигации клавиатурой; избыточная нагрузка глобальных слушателей на каждый клик и нажатие клавиши в документе.
- **Recommendation**: Подключать глобальные слушатели `click`/`keydown` только при `isOpen === true` (через `watch(isOpen, ...)` + `onWatcherCleanup`), закрывать поповер при `focusout` за пределы `rootEl` и возвращать фокус на триггер при закрытии по `Escape`.

#### [MEDIUM] Нет кнопки повтора при ошибке анализа игрока (тупиковое состояние UX)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C09 UI / UX
- **File & Location**: `app/pages/match/[id]/index.vue:76-84, 410-415`
- **Evidence**:
  ```vue
  <UiState
    v-else-if="analysisError"
    kind="error"
    title="Ошибка анализа"
    :description="analysisError"
  />
  ```
  При этом `selectPlayer` (строки `76-78`) игнорирует повторный клик по уже выбранному игроку: `if (accountId === selectedAccountId.value) return`.
- **Explanation**: В отличие от `rosterError` (где есть кнопка `Повторить` через `refreshRoster()`), для `analysisError` не предусмотрено ни кнопки повтора, ни сброса ошибки повторным кликом на героя в `MatchRoster`.
- **Impact**: При временной ошибке Deadlock API (`429`/`503`) пользователь не может перезапустить анализ выбранного героя без полной перезагрузки страницы или переключения на другого героя и обратно.
- **Recommendation**: Добавить в слот `#actions` компонента `UiState` для `analysisError` кнопку `UiButton` ("Повторить"), вызывающую `fetchAnalysisNow(matchIdParam.value, selectedAccountId.value, selectedMinBadge.value)`.

#### [MEDIUM] `font-display: block` вызывает FOIT и делает неэффективными fallback-метрики шрифтов
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C13 Performance
- **File & Location**: `app/assets/scss/_fonts.scss:31-82`, `nuxt.config.ts:32-69`
- **Evidence**:
  - В `app/assets/scss/_fonts.scss:3-26` настроены fallback-гарнитуры с `size-adjust`, `ascent-override`, `descent-override` (`Oswald Fallback`, `IBM Plex Sans Fallback`, `IBM Plex Mono Fallback`), но во всех 6 `@font-face` (`_fonts.scss:31-82`) указано `font-display: block;`.
  - В `nuxt.config.ts:62-68` предзагружается `ibm-plex-mono-500-latin.woff2` (15 KB), тогда как большинство числовых KPI (`@include tabular-nums` + `font-weight: 600`) используют `ibm-plex-mono-600-latin.woff2` (16 KB), который не предзагружается.
- **Explanation**: `font-display: block` скрывает текст на период блокировки (до 3 секунд) при медленной загрузке, не показывая настроенные метрически совместимые fallback-шрифты.
- **Impact**: Ухудшение FCP/LCP (FOIT - невидимый текст) на мобильных и медленных сетях, плюс лишний preload не доминирующего начертания `500` вместо `600`.
- **Recommendation**: Заменить `font-display: block` на `font-display: swap` (или `optional`), чтобы задействовать уже настроенные fallback-метрики без CLS, и пересмотреть preload для `ibm-plex-mono-600-latin.woff2`.

#### [MEDIUM] Пробелы в unit-тестах ядра оптимизатора/порядка закупки и нестабильная проверка wall-clock времени `< 50ms`
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C16 Testing
- **File & Location**: `tests/analyzer/recommend-build.test.ts:461`, `shared/analyzer/optimizer.ts`, `shared/analyzer/purchase-order.ts`, `app/utils/formatters.ts`
- **Evidence**:
  - `tests/analyzer/recommend-build.test.ts:461`: `expect(result.statsMeta.optimizerRuntimeMs).toBeLessThan(50)`
  - Для `shared/analyzer/optimizer.ts` (990 строк) отсутствует выделенный файл `tests/analyzer/optimizer.test.ts` (прямо не тестируются `buildSynergyMatrix`, `computeLeaveOneOutImpacts`, `computeSubsetEhp`, краевые бюджеты и конфликты).
  - В `tests/analyzer/purchase-order.test.ts` только 1 тест (не покрыты пустой билд, бюджет `< 16000`, многоуровневые цепочки T1->T2->T3 и защита от циклов графа).
  - Чистые утилиты `app/utils/formatters.ts` и вспомогательные функции `server/utils/deadlock-client.ts` (`quantizeBadgeToTier`, `isAbortError`, маппинг ошибок) не покрыты тестами.
- **Explanation**: Проверка абсолютного времени `performance.now() < 50` в обычном unit-тесте зависит от загрузки CPU и может давать ложные падения в CI, а отсутствие прямых unit-тестов на `optimizer.ts` и ветки `purchase-order.ts` повышает риск скрытых регрессий при рефакторинге.
- **Impact**: Возможная флаковость тестового прогона и слабая защита от логических регрессий в самых сложных модулях анализатора.
- **Recommendation**: Убрать wall-clock порог `< 50ms` из unit-теста (при необходимости перенести в отдельный `vitest bench`), добавить unit-тесты для `optimizer.ts`, краевых сценариев `purchase-order.ts` и `formatters.ts`.

---

### Low

#### [LOW] Неиспользуемый публичный серверный endpoint `/api/matches/recent` и мертвый код `fetchRecentStandardMatches`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C14 Security
- **File & Location**: `server/api/matches/recent.get.ts:1-23`, `server/utils/deadlock-client.ts:1375-1408`
- **Evidence**: Поиск по всему репозиторию (`app/`, `server/`, `shared/`, `tests/`) не находит ни одного обращения к `/api/matches/recent`; главная страница использует клиентский `useRecentMatches` поверх `localStorage`.
- **Explanation**: Неиспользуемый Nitro-роут остается доступным в продакшене и при вызове инициирует запросы к `clients.matches.recentlyFetched()` и `fetchDeadlockCatalog()`.
- **Impact**: Лишний неподдерживаемый код и ненужная поверхность внешних API-запросов.
- **Recommendation**: Либо удалить endpoint и `fetchRecentStandardMatches` (после согласования), либо осознанно подключить его в UI, если он нужен для блока примеров матчей.

#### [LOW] Импорт DTO-типов из `server/api/` напрямую в клиентские файлы `app/`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C02 Consistency
- **File & Location**: `app/pages/match/[id]/index.vue:2`, `app/components/MatchRoster.vue:2`, `server/api/match/[id].get.ts:7-28`
- **Evidence**:
  - `app/pages/match/[id]/index.vue:2`: `import type { MatchRosterResponse } from '~~/server/api/match/[id].get'`
  - `app/components/MatchRoster.vue:2`: `import type { MatchRosterPlayer } from '~~/server/api/match/[id].get'`
- **Explanation**: Хотя `import type` стирается при сборке, все остальные контракты API (`MatchBuildAnalysis`, `CatalogHero`, `ResolvedBadgeInfo`) вынесены в `shared/types/deadlock.ts`. Зависимость `app/ -> server/` нарушает единообразие 3-слойной архитектуры (`app/` / `server/` / `shared/`).
- **Impact**: Низкий; усложняет поддержание строгих границ слоев и рефакторинг серверных роутов.
- **Recommendation**: Перенести `MatchRosterPlayer` и `MatchRosterResponse` в `shared/types/deadlock.ts` и импортировать оттуда в `server/` и `app/`.

#### [LOW] Отсутствие `encodeURIComponent` в URL клиентских запросов и ненормализованный ключ кэша `preKey`
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C14 Security / C02 Consistency
- **File & Location**: `app/pages/match/[id]/index.vue:24, 160, 190`, `app/pages/match/[id]/card.vue:34`, `server/api/match/[id]/analyze.get.ts:86-88`
- **Evidence**:
  - Клиент подставляет `matchIdParam.value` напрямую в `` `/api/match/${matchIdParam.value}` `` и `` `/api/match/${matchId}/analyze` ``.
  - В `server/api/match/[id]/analyze.get.ts:86`: `const preKey = `${id}:${targetAccountId}:...`` строится из сырой строки `id` до приведения к числу `numericId` (как в `deadlock-client.ts:826`).
- **Explanation**: Vue Router декодирует URL-кодированные символы в `route.params.id` (например, `%3F` -> `?`, `%23` -> `#`), поэтому некорректный сегмент пути может искажать итоговый URL `$fetch`/`useFetch`. На сервере ID вида `0157818363` и `157818363` создают дубликаты записей в `analysisCache`.
- **Impact**: Низкий (сервер все равно валидирует `Number.isInteger(numericId) && numericId > 0`), но возможна фрагментация кэша и некорректные клиентские запросы на битых URL.
- **Recommendation**: Оборачивать `matchId` в `encodeURIComponent(...)` на клиенте и нормализовать `numericId` в `analyze.get.ts` до вычисления `preKey`.

#### [LOW] Неотменяемая очередь ClickHouse в `fetchHeroCoreAnalytics` и FIFO-вытеснение кэшей без очистки просроченных записей
- **Finding Type**: Potential Risk
- **Confidence**: Medium
- **Category**: C13 Performance / C04 Code Quality
- **File & Location**: `server/utils/deadlock-client.ts:420-432, 971-1164`, `server/api/match/[id]/analyze.get.ts:159-167`
- **Evidence**:
  - `fetchHeroCoreAnalytics` ставит 8 запросов (и до 24 при fallback-расширении окна/ранга в `fetchRankFilteredHeroAnalytics`) в глобальный семафор `MAX_CONCURRENT_CLICKHOUSE = 2` без механизма отмены невостребованных задач в очереди.
  - `setBoundedCache` удаляет первый ключ вставки (`map.keys().next().value`) без проверки истекших записей и без обновления порядка при cache hit (FIFO вместо LRU).
- **Explanation**: При быстром переборе некэшированных героев очередь ClickHouse на 2 слота заполняется ненужными запросами, а FIFO-вытеснение может удалять горячие записи раньше просроченных.
- **Impact**: Повышенная задержка при переключении героев на холодном кэше и преждевременные промахи кэша под нагрузкой.
- **Recommendation**: В `setBoundedCache` и `analysisCache` обновлять позицию ключа при чтении (LRU) и удалять истекшие записи перед вытеснением живых.

#### [LOW] Рассинхронизация списка модулей в `AGENTS.md` и отсутствие базовых файлов `docs/ai/`
- **Finding Type**: Improvement Suggestion
- **Confidence**: High
- **Category**: C08 Project Agreements
- **File & Location**: `AGENTS.md:83-87`
- **Evidence**: В разделе 7 `AGENTS.md` перечислены только 7 примитивов `app/components/ui/` (отсутствуют `Meter`, `Popover`, `Stat`), не отражены новые доменные компоненты (`CoachingOverview`, `DeathMapPlot`, `EconomyCurveChart`, `EnemyItemsList`, `HeroDossier`) и новые модули `shared/analyzer/` (`coaching.ts`, `item-stats.ts`, `match-normalizer.ts`, `matchup-bayes.ts`). Папка `docs/ai/` (`architecture.md`, `conventions.md`, `decisions.md`) отсутствует.
- **Explanation**: После выполнения Stage 1-3 структура проекта расширилась, и документация соглашений отстает от фактического состава модулей.
- **Impact**: Незначительный дрейф контекста при онбординге и автоматическом аудите.
- **Recommendation**: Обновить перечень модулей в `AGENTS.md` и при желании зафиксировать принятые архитектурные решения (ADR) в `docs/ai/decisions.md`.

---

## 4. Проверенные чистые области (Verified Clean Areas)

- **Типобезопасность (`pnpm typecheck`, C04)**: TypeScript 6 в режиме `strict: true` проходит без ошибок; в `app/`, `server/`, `shared/` нет ни одного `any` или `as any`.
- **SCSS, ITCSS, Cascade Layers, BEM, Design Tokens и UI Kit (`pnpm lint:styles`, C10/C11/C12)**:
  - `stylelint` проходит с 0 ошибками и 0 предупреждениями.
  - В `app/assets/scss/main.scss` строго соблюден порядок `@layer reset, base, objects;`, `_utilities.scss` - единственный файл с `!important`.
  - В компонентах и страницах нет захардкоженных hex/rgb цветов и raw `z-index` (все через токены `_tokens.scss`), нет двойного `__` в BEM-классах.
  - Все `:deep(...)` правила для PDF-печати в `app/pages/match/[id]/card.vue:332-361` соответствуют актуальным классам компонентов.
- **Контрастность и иерархия заголовков (C15)**:
  - Программно проверен контраст WCAG 2.1 AA для всех текстовых токенов на всех поверхностях (`canvas`, `surface`, `elevated`, `hover`, `inset`): минимальный контраст `--color-text-muted` (`#a39988`) на `--color-bg-hover` (`#28241e`) составляет **5.49:1** (выше порога 4.5:1), контраст основной кнопки (`#14110c` на `#e69524`) - **7.79:1**.
  - Иерархия заголовков `h1 -> h2 -> h3 -> h4 -> h5` выдержана последовательно на всех страницах (`index.vue`, `match/[id]/index.vue`, `match/[id]/card.vue`).
- **Базовая безопасность (C14)**: `vue/no-v-html: error` активен и соблюден (0 использований `v-html` / `innerHTML`), `deadlockApiKey` хранится строго в серверном `runtimeConfig`, `.env` добавлен в `.gitignore`.
- **Изоляция `shared/` и `server/` (C01/C08)**: `shared/` не содержит импортов `vue`, `nuxt`, `h3`, `app/`, `server/`; `server/` не импортирует `app/`; не добавлены несогласованные Pinia или E2E-фреймворки.
- **Математическая и алгоритмическая чистота `optimizer.ts` / `threat-profile.ts` (C06/C07)**: декомпозиция `optimizer.ts` и `threat-profile.ts` укладывается в лимит сложности ESLint; `optimizer.ts` использует битовые маски конфликтов `O(1)` и инкрементальный log-survival EHP; все 41 тест в `tests/` проходят.
