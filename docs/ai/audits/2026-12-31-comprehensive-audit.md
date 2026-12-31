# Комплексный аудит и Code Review (`LOCK+`)

- **Дата**: 2026-12-31
- **Профиль**: `full` (`C01`-`C16`)
- **Область**: Полный репозиторий с фокусом на незакоммиченные изменения поиска игроков, маршрута `/player/[id]`, 20-матчевой оценки перформанса, `RankBadge` и обогащения рангов в `/match/[id]`.
- **Инструменты статического анализа**:
  - `nuxt typecheck` (`vue-tsc`): PASS (3.19s)
  - `eslint .`: PASS (0 errors, 0 warnings)
  - `stylelint "app/**/*.{scss,vue}"`: PASS (0 errors, 0 warnings)
  - `vitest run`: PASS (28 test files, 152 tests)

---

## Executive Summary

| Severity | Confirmed Defect | Potential Risk | Всего |
| --- | :---: | :---: | :---: |
| **Critical** | 0 | 0 | **0** |
| **High** | 2 | 0 | **2** |
| **Medium** | 3 | 1 | **4** |
| **Low** | 2 | 0 | **2** |

---

## Findings

### [HIGH] Смешивание Street Brawl в 20-матчевом перформанс-рейтинге (`playerHeroStats` без `gameMode: 'normal'`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C03 Regression / C08 Project Agreements (ADR-0008)
- **File & Location**: `app/services/deadlock/player.ts:310-355`
- **Evidence**: `fetchRecentPerformanceSafe` фильтрует `standardMatches` (`modeCategory !== 'brawl'`) и запрашивает `fetchHeroRoleBenchmarks({ gameMode: 1 })`, но вызывает `clients.players.playerHeroStats({ accountIds: [accountId], minMatchId })` без `gameMode: 'normal'`.
- **Explanation**: Без фильтра `gameMode: 'normal'` API возвращает агрегированную статистику по всем режимам начиная с `minMatchId`, включая Street Brawl.
- **Impact**: Искажение 4 осей и итоговой оценки `S+..F` у игроков, чередующих Street Brawl и обычные/рейтинговые матчи.
- **Recommendation**: Передавать `gameMode: 'normal'` в `clients.players.playerHeroStats`.

### [HIGH] Гонка `router.replace` в `resetFilters()` ломает сброс фильтров истории матчей
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C03 Regression / C04 Code Quality
- **File & Location**: `app/widgets/player/PlayerRecentMatches.vue:146-150`, `app/pages/player/[id]/index.vue:88-140`
- **Evidence**: `resetFilters()` синхронно вызывает `modeFilter.value = 'all'`, `heroFilter.value = ''`, `currentPage.value = 1`, каждый из которых копирует текущий `route.query` и вызывает асинхронный `router.replace`.
- **Explanation**: Последний `router.replace` перезаписывает предыдущие вызовы устаревшими query-параметрами из `route.query`.
- **Impact**: Кнопка "Сбросить фильтры" не сбрасывает `mode` и/или `hero`, когда активно несколько параметров одновременно.
- **Recommendation**: Выполнять единый атомарный `router.replace` через событие `resetFilters` от `PlayerRecentMatches.vue` к `app/pages/player/[id]/index.vue`.

### [MEDIUM] Отравление кеша при частичных сбоях в `loadPlayerProfile` и `searchPlayers`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C08 Project Agreements (AGENTS.md / ADR-0005) / C13 Performance
- **File & Location**: `app/services/deadlock/player.ts:127-194`, `app/services/deadlock/player.ts:216-361`, `app/services/deadlock/player.ts:406-485`
- **Evidence**: `fetchRecentTeammatesSafe` и `fetchRecentPerformanceSafe` перехватывают ошибки без выставления `hadPartialFailure = true`; `searchPlayers` кеширует пустые/синтетические результаты при временных ошибках `direct_account` и `numeric_candidate`.
- **Explanation**: При `429`/`503`/`504` деградированный профиль кешируется на полные 5 минут (`PROFILE_TTL_MS`) вместо 90 секунд (`PARTIAL_PROFILE_TTL_MS`), а ошибки поиска кешируются на 60-180 секунд.
- **Impact**: Нарушение политики кеширования ADR-0005 и скрытые деградации данных.
- **Recommendation**: Возвращать флаг `failed` из вспомогательных загрузчиков, выставлять `hadPartialFailure = true` в `loadPlayerProfile` и не кешировать ошибочные результаты в `searchCache`.

### [MEDIUM] Неконсистентная синхронизация `route.query.q` на главной странице
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C09 UI / UX
- **File & Location**: `app/pages/index.vue:21-28`, `app/pages/index.vue:105-115`
- **Evidence**: `hasActiveSearch` инициализируется как `Boolean(activePlayerQuery.value)`, а `watch(() => route.query.q)` игнорирует `q.length < 2`.
- **Explanation**: Переход по логотипу `LOCK+` (`to="/"`) с `/?q=Shroud` не закрывает панель результатов; прямой переход на `/?q=a` показывает пустой результат без запроса.
- **Impact**: Сломанный возврат на главную с экрана поиска и ложный empty-state для 1-символьных query.
- **Recommendation**: Инициализировать `hasActiveSearch = ref(activePlayerQuery.value.length >= 2)` и сбрасывать состояние поиска в `watch(() => route.query.q)` при `q.length < 2`.

### [MEDIUM] Нарушение иерархии WAI-ARIA Combobox/Listbox и отсутствие прокрутки активного пункта
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C15 Accessibility
- **File & Location**: `app/widgets/match/MatchSearchForm.vue:280-303`, `app/widgets/match/MatchSearchForm.vue:375-425`
- **Evidence**: `<div role="listbox">` оборачивает `<ul>` с `<li role="option">`; `aria-controls` указывает на отсутствующий `listboxId` при закрытом dropdown; навигация стрелками не прокручивает активный пункт.
- **Explanation**: В WAI-ARIA 1.2 `role="listbox"` обязан напрямую владеть `role="option"` без промежуточной роли `list`.
- **Impact**: Снижение доступности автодополнения для скринридеров и клавиатуры.
- **Recommendation**: Перенести `role="listbox"` и `:id="listboxId"` на `<ul>`, условно биндить `aria-controls` и вызывать `scrollIntoView({ block: 'nearest' })` для активного пункта.

### [MEDIUM] Избыточный последовательный сетевой водопад в `loadPlayerProfile`
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C13 Performance
- **File & Location**: `app/services/deadlock/player.ts:406-464`
- **Evidence**: `fetchRecentPerformanceSafe` ожидает завершения всего первого `Promise.all`, включая `fetchRecentTeammatesSafe` и общий `playerHeroStats`.
- **Explanation**: Для запуска `fetchRecentPerformanceSafe` нужны только `catalog`, `rankResponse` и `rawMatchHistory`.
- **Impact**: Медленный ответ `mateStats` задерживает запуск 20-матчевого расчета и рендер `/player/[id]`.
- **Recommendation**: Запускать `fetchRecentPerformanceSafe` параллельно с `fetchRecentTeammatesSafe` и общим `playerHeroStats` сразу после резолва `catalog`, `rankResponse` и `rawMatchHistory`.

### [LOW] Несанитизированный URL аватара Steam в `match.ts`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C14 Security
- **File & Location**: `app/services/deadlock/match.ts:103-110`
- **Evidence**: `avatar: p.avatarmedium || p.avatar || null` без `sanitizeHttpsImageUrl`.
- **Recommendation**: Применить `sanitizeHttpsImageUrl(p.avatarmedium || p.avatar)`.

### [LOW] Отсутствуют unit-тесты на оркестрацию и кеширование в `app/services/deadlock/player.ts`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C16 Testing
- **File & Location**: `app/services/deadlock/player.ts`
- **Recommendation**: Добавить unit-тесты для `searchPlayers` и `loadPlayerProfile` (режим `normal`, короткий TTL при частичном сбое, защита от отравления кеша).

---

## Проверенные чистые области

- Границы слоев (`shared/` без Vue/Nuxt/API-клиента, `app/components/ui/` без доменной логики, отсутствие `server/` и Pinia).
- Безопасность (`v-html` отсутствует, `target="_blank"` с `rel="noopener noreferrer"`, валидация Steam URL и cookie `useRecentPlayers`).
- Дизайн-система, токены `_tokens.scss`, BEM/SCSS и типографическая дисциплина ADR-0007.
- Управление конкурентностью и отменой запросов (`withClickhouseSlot`, `CancellableInFlightMap`, `AbortController`).
