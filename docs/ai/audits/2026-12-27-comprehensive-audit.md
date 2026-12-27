# Комплексный аудит проекта `lock-plus` (LOCK+)

## 1. Метаданные аудита

- **Цель**: весь проект (`app/`, `server/`, `shared/`, `tests/`, конфиги)
- **Дата**: 2026-12-27
- **Профиль**: `full` (`C01`-`C16`)
- **Стек**: Nuxt 4.7.1, Vue 3.5.48, Vue Router 5.7.6, TypeScript 6.0 (`strict: true`), Sass 2.2 (ITCSS + CSS Cascade Layers + BEM), ESLint 10 (`@antfu/eslint-config` + `vuejs-accessibility` + `antislop` + `sonarjs`), Stylelint 18, Vitest 5.1.2
- **Автоматические проверки**:
  - `nuxt typecheck`: **PASS** (0 ошибок)
  - `eslint .`: **PASS** (0 ошибок/предупреждений)
  - `stylelint "app/**/*.{scss,vue}"`: **PASS** (0 ошибок/предупреждений)
  - `vitest run`: **PASS** (12 файлов, 52/52 теста пройдено)

## 2. Executive Summary

| Severity | Количество | Confirmed Defect | Potential Risk | Improvement Suggestion |
| --- | :---: | :---: | :---: | :---: |
| Critical | 0 | 0 | 0 | 0 |
| High | 1 | 1 | 0 | 0 |
| Medium | 6 | 4 | 2 | 0 |
| Low | 4 | 1 | 1 | 2 |

## 3. Находки

### [High] Блокирующий client-side переход на `/match/[id]?player=...`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C13 Performance / C09 UI / UX
- **File & Location**: `app/pages/match/[id]/index.vue:38-73`
- **Evidence**: `rosterPromise` использует `lazy: import.meta.client`, но `initialAnalysisPromise` вызывает `useAsyncData(...)` без `lazy: import.meta.client` и ждётся через `await Promise.all([rosterPromise, initialAnalysisPromise])`.
- **Explanation**: При клиентской навигации на маршрут с `?player=...` (например, со страницы `/match/[id]/card`) Nuxt блокирует переход роута до полного завершения `/api/match/:id/analyze`.
- **Impact**: Зависание интерфейса на 1-5+ секунд при переходе с PDF-карточки обратно к матчу.
- **Recommendation**: Выполнять `initialAnalysisPromise` только на сервере (`import.meta.server`), а на клиенте инициировать загрузку через `fetchAnalysisNow` с `analysisLoading` и `AbortController`.

### [Medium] `UiSelect`: невозможность выбора опций скринридером и отсутствие автоскролла активной опции
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility
- **File & Location**: `app/components/ui/Select.vue:92-120, 215-239`
- **Evidence**: `<li role="option">` слушает только `@mousedown.prevent="selectByIndex(idx)"` (нет `@click`), а при `ArrowDown`/`ArrowUp` активная опция не прокручивается в видимую область `.ui-select__menu`.
- **Explanation**: Скринридеры при активации `role="option"` отправляют `click` без `mousedown`. При 12 опциях в выпадающем списке активный пункт уходит за пределы `max-height: 260px`.
- **Impact**: Блокировка выбора ранга для пользователей скринридеров и ухудшение клавиатурной навигации.
- **Recommendation**: Использовать `@click="selectByIndex(idx)"` вместе с `@mousedown.prevent` и вызывать `scrollIntoView({ block: 'nearest' })` при изменении `activeIndex`.

### [Medium] Избыточное число Tab-остановок и несбрасываемый `activeIdx` в `EconomyCurveChart`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility / C09 UI / UX
- **File & Location**: `app/components/EconomyCurveChart.vue:15, 281-296`
- **Evidence**: Каждая точка графика имеет `tabindex="0"`, а `activeIdx` не сбрасывается при изменении `props.economy`.
- **Explanation**: 30-60+ отдельных Tab-остановок затрудняют навигацию с клавиатуры; при смене игрока в том же матче сохраняется старый индекс точки.
- **Impact**: Нарушение эргономики клавиатурной навигации и устаревший readout при смене игрока.
- **Recommendation**: Реализовать roving `tabindex` с `ArrowLeft`/`ArrowRight`/`Home`/`End` и сбрасывать `activeIdx` через `watch`.

### [Medium] Невалидная вложенность HTML (`<div>` внутри `<span>`) в `UiPopover`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility / C04 Code Quality
- **File & Location**: `app/components/ui/Popover.vue:76-105`
- **Evidence**: Корневой `<span ref="rootEl" class="ui-popover">` содержит `<div :id="panelId" role="dialog">`.
- **Explanation**: Flow-элемент внутри phrasing-элемента нарушает HTML5 content model.
- **Impact**: Риск hydration mismatch и некорректного дерева доступности.
- **Recommendation**: Заменить корневой `<span>` на `<div>`.

### [Medium] Отмена клиентского запроса не освобождает ClickHouse-очередь на сервере
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C13 Performance / C01 Architecture
- **File & Location**: `server/api/match/[id]/analyze.get.ts:112-199`, `server/utils/deadlock-client.ts:1058-1063`
- **Evidence**: `analyze.get.ts` не пробрасывает `AbortSignal` в `computeMatchAnalysis`, а `fetchHeroCoreAnalytics` не принимает `AbortSignal`.
- **Explanation**: При быстром переключении игроков старые запросы продолжают занимать слоты `MAX_CONCURRENT_CLICKHOUSE = 2`.
- **Impact**: Задержка актуального анализа и лишняя нагрузка на лимиты Deadlock API.
- **Recommendation**: Вести ref-count подписчиков в `inFlightAnalyses` и отменять upstream `AbortController`, когда отключился последний подписчик.

### [Medium] Повторная фильтрация и сортировка `curve` внутри `snapshots.map` в `coaching.ts`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C06 Algorithmic Complexity
- **File & Location**: `shared/analyzer/coaching.ts:31-43, 217-237`
- **Evidence**: `buildEconomyCurve` вызывает `interpolateCurvePoint`, который на каждом шаге фильтрует и сортирует весь массив `curve`.
- **Explanation**: `O(S * C log C)` вместо `O(C log C + S * C)`.
- **Impact**: Избыточные аллокации и нагрузка на CPU/GC при генерации отчёта.
- **Recommendation**: Подготовить отфильтрованную и отсортированную кривую один раз через `preparePerformanceCurve`.

### [Medium] Пробелы в unit-тестах для кэша, рангов, upgrade-DAG и советов
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C16 Testing
- **File & Location**: `server/utils/cache.ts`, `shared/analyzer/ranks.ts`, `shared/analyzer/upgrade-chains.ts`, `shared/analyzer/build-evaluator.ts`, `tests/analyzer/advice.test.ts`
- **Evidence**: Отсутствуют прямые тесты для `BoundedTtlCache`, `ranks.ts`, `upgrade-chains.ts`; `advice.test.ts` содержит 1 тест.
- **Impact**: Повышенный риск регрессий.
- **Recommendation**: Добавить unit-тесты для указанных модулей и расширить `advice.test.ts`.

### [Low] Неочищаемый `setTimeout` при копировании ссылки в `card.vue`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality
- **File & Location**: `app/pages/match/[id]/card.vue:58-72`
- **Recommendation**: Хранить timer ID, очищать перед повторным запуском и в `onBeforeUnmount`.

### [Low] Модульный синглтон `inFlightRequest` в `useSemanticIconsFallback`
- **Finding Type**: Potential Risk
- **Confidence**: Medium
- **Category**: C01 Architecture
- **File & Location**: `app/composables/useSemanticIconsFallback.ts:3-25`
- **Recommendation**: Добавить guard `if (!import.meta.client) return null` внутри `loadFallbackIcons()`.

### [Low] Непоследовательное использование `message` и `statusMessage` с кириллицей в `createError`
- **Finding Type**: Improvement Suggestion
- **Confidence**: High
- **Category**: C02 Consistency
- **File & Location**: `server/utils/deadlock-client.ts:192-218`, `server/api/match/[id].get.ts:10`, `server/api/match/[id]/analyze.get.ts:75-92`
- **Recommendation**: Передавать русские сообщения единообразно в `message`.

### [Low] Агрессивный `preload` всех 8 файлов шрифтов в `nuxt.config.ts`
- **Finding Type**: Improvement Suggestion
- **Confidence**: Medium
- **Category**: C13 Performance
- **File & Location**: `nuxt.config.ts:36-91`
- **Recommendation**: Оставить `preload` только для основных кириллических above-the-fold начертаний (`ibm-plex-sans-cyrillic`, `oswald-cyrillic`).

## 4. Подтверждённо чистые области

- Архитектурные границы (`shared/` / `server/` / `app/` / `app/components/ui/`).
- ITCSS, CSS Cascade Layers, дизайн-токены (`0` хардкодных цветов/`z-index`), print `:deep(...)` селекторы.
- Безопасность (`v-html` запрещён и отсутствует, `deadlockApiKey` только на сервере, строгая валидация параметров и cookie).
