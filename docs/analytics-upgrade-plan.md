# LOCK+ - План модернизации аналитики и коучинга

Этот документ фиксирует архитектуру, математическую модель, проверенные факты телеметрии Deadlock API и поэтапный план развития аналитического движка LOCK+.

## Статус этапов

| Этап | Название | Статус | Коммит |
| --- | --- | --- | --- |
| Stage 1 | Engine Core Fix (данные, KV3-парсер, 3-line normalizer, pre-mitigation threat math) | Выполнен | `40e57a0` |
| Stage 2 | Optimizer v3 (`enemy_hero` Empirical Bayes, state-conditioned WPA, физика EHP/shred, Build Efficiency Score) | Выполнен | `4e56401` |
| Stage 3 | 5-Dimensional Coaching Engine & UI Upgrade (включая калибровку `Unspent Gold/AP`) | Выполнен | текущий коммит |
| Stage 4 | What-If Interactive Build Sandbox (интерактивная симуляция замен слотов) | Запланирован | - |

---

## Проверенные факты Deadlock API и телеметрии Valve

Все формулы в движке опираются на проверенные структуры `api.deadlock-api.com` и `assets.deadlock-api.com`:

- **3-line карта и Flex-слоты:** текущая карта Deadlock - 3-лайновая (4 флекс-слота открываются через 3 Walker'а + набор стражей/шрайнов). `shared/analyzer/match-normalizer.ts` нормализует тайминги открытия слотов и структуру объективов с учетом 3-лайновой карты.
- **Матрица урона (`damage_matrix`):**
  - Временные ряды `sample_time_s` и массивы `damage` выравниваются по правому краю (последние сэмплы соответствуют концу матча).
  - Поле `stat_type` различает `0..7`: нанесенный/полученный урон до и после снижения резистами (pre-mitigation vs mitigated), урон по типам (Gun / Spirit / Melee) и смертельный урон (lethal).
- **Каталог предметов и KV3-свойства:**
  - `assets.deadlock-api.com` отдает точные свойства предметов (`properties`), включая резисты, шред, антихил, лайфстил, щиты, кд-редакшн, анти-CC и компоненты апгрейдов.
  - В `shared/analyzer/item-stats.ts` и `shared/analyzer/item-tags.ts` теги и боевые характеристики извлекаются data-driven из свойств каталога, а не из захардкоженных словарей.
- **Аналитические бакеты `AnalyticsApi`:**
  - `itemStats(bucket="enemy_hero")` возвращает срез по всем вражеским героям в одном hero-level кэшируемом запросе (используется для matchup Empirical Bayes lift).
  - `itemWpaStats(bucket="win_probability")` возвращает 10 бакетов вероятности победы (`0, 10, 20, ..., 90`) для state-conditioned WPA (ahead / even / behind).
  - `playerPerformanceCurve` и `abilityMaxFirstStats` кэшируются на уровне героя+ранга (TTL 2ч) и используются для сравнения темпа фарма, смертей, баффов и прокачки способностей.
  - `MapApi.getMap()` отдает `radius` (`10752`) и текстуру карты `images.mid` для отрисовки точек смертей.
- **Единицы измерения `custom_user_stats` (проверено на всех 12 игроках Ascendant-матча `158119859`, 30.33 мин):**
  - `id 17` (`Unspent Gold Minutes`): интеграл **души x минуты** (`47 365 .. 68 956` за 30.33 мин -> `1 561 .. 2 273` душ в среднем в кармане, медиана ~`1 735`). Делится на `durationMin` для получения `avgUnspentSouls` и сравнивается с медианой лобби.
  - `id 18` (`Unspent AP Minutes`): интеграл **AP x минуты** (`29 .. 48` за 30.33 мин -> `0.96 .. 1.58` AP в среднем). Делится на `durationMin` для получения `avgUnspentAp` и штрафуется только при `>= 2.5` AP.
  - `id 10` (`Bullet Stats##HeroHitRate`), `id 11` (`Bullet Stats##HeadshotRate`): целочисленные проценты.
  - `id 60` (`Parry Success`), `id 68` (`Parry Miss`): счетчики парирований (могут отсутствовать при 0).

---

## Выполненные этапы

### Stage 1 - Engine Core Fix (`40e57a0`)

- Data-driven парсер KV3-свойств предметов (`shared/analyzer/item-stats.ts`) и тегов (`shared/analyzer/item-tags.ts`).
- Патч-зависимая загрузка каталога, нормализация 3-line карты, Flex-слотов и right-aligned `damage_matrix` (`shared/analyzer/match-normalizer.ts`).
- Расчет угроз до резистов (pre-mitigation), разбивка lethal-урона, фазы Lane / Mid / Late, Top-5 источников урона, сустейн врагов + покрытие антихилом команды, частота Hard CC (`shared/analyzer/threat-profile.ts`).
- Покрытие тестами: `tests/analyzer/item-stats.test.ts`, `tests/analyzer/match-normalizer.test.ts`, `tests/analyzer/threat-profile.test.ts`.

### Stage 2 - Optimizer v3 (`4e56401`)

- Модуль байесовского скоринга (`shared/analyzer/matchup-bayes.ts`):
  - Threat-weighted Empirical Bayes shrinkage по `itemStats(bucket="enemy_hero")`.
  - Inverse-variance state-conditioned WPA по `itemWpaStats(bucket="win_probability")`.
- Физическая модель EHP и шреда (`shared/analyzer/optimizer.ts`):
  - `O(1)` log-survival EHP для мультипликативного стакинга резистов и аддитивного резист-шреда.
  - Декомпозиция оптимизатора до когнитивной сложности `<= 15`.
- Archetype-aware `BuildEfficiencyBreakdown` в `shared/analyzer/recommend-build.ts` (вместо упрощенного совпадения со статичной сборкой).
- Покрытие тестами: `tests/analyzer/matchup-bayes.test.ts`.

### Stage 3 - 5-Dimensional Coaching Engine & UI Upgrade

- Серверный слой: добавлены `MapApi.getMap()` в каталог, `playerPerformanceCurve` и `abilityMaxFirstStats` в 2-часовой кэш героя (`server/utils/deadlock-client.ts`, `server/api/match/[id]/analyze.get.ts`).
- Чистый 5-мерный движок коучинга (`shared/analyzer/coaching.ts`):
  1. **Лейнинг (0-9 мин):** разница Net Worth против оппонента по линии, CS efficiency (`creepKills / possibleCreeps`), денаи, ранние смерти.
  2. **Экономика:** сравнение кривой фарма игрока с `playerPerformanceCurve` (z-score), структура источников душ, постоянные баффы со статуй/ящиков, средний запас душ в кармане (`avgUnspentSouls`) относительно медианы лобби.
  3. **Способности:** порядок прокачки, первый замакшенный скилл против меты (`abilityMaxFirstStats` с WR delta), средний запас AP в кармане (`avgUnspentAp`).
  4. **Позиционирование и выживаемость:** instant/burst смерти (`TTK <= 3.5s`), доля времени в таверне, нормализованные координаты смертей на миникарте.
  5. **Боевая эффективность / механика:** точность стрельбы, процент хедшотов, баланс парирований, урон по боссам/объективам.
  - Ранжированный блок **Top-3 конкретных действий** с доказательствами, рекомендациями и оценкой влияния.
- UI-обновление:
  - Новый компонент `app/components/CoachingOverview.vue` и вкладка `"Коучинг"` в `app/pages/match/[id]/index.vue`.
  - Расширенный `app/components/ThreatProfileCard.vue` (pre-mitigation vs mitigated, lethal, фазы, Top-5 источников урона, антихил, Hard CC, Combat EHP).
  - Print/PDF-совместимый блок `"План улучшений"` в `app/pages/match/[id]/card.vue`.
- Покрытие тестами: `tests/analyzer/coaching.test.ts` (включая регрессию по `avgUnspentSouls` / `avgUnspentAp`).

---

## Stage 4 - What-If Interactive Build Sandbox (Запланирован)

**Цель:** дать игроку возможность в реальном времени менять предметы в своем финальном билде прямо на странице разбора матча и мгновенно видеть математический эффект замены (без повторных сетевых запросов к Deadlock API).

### Ключевые возможности
1. **Интерактивный редактор слотов:**
   - Клик по любому предмету в финальной сборке игрока открывает выбор замены из доступных предметов каталога (с поиском, фильтром по категории Weapon / Vitality / Spirit, тиру и тегам, плюс быстрые предложения из рекомендаций оптимизатора).
   - Поддержка сценариев: заменить предмет, продать/добавить в пустой слот, откатить к фактическому билду матча ("Сбросить"), применить рекомендованный билд целиком ("Применить топ-билд").
2. **Мгновенный клиентский пересчет математики (100% pure `shared/`):**
   - **Delta EHP против фактического профиля угроз врага:** изменение эффективного HP против Bullet / Spirit / Total урона данного матча с учетом реального шреда врагов и мультипликативных резистов.
   - **Delta DPS / Power / Sustain:** изменение Weapon Power, Spirit Power, Fire Rate, Ammo, Lifesteal, Cooldown Reduction и инвестиционных порогов (`investments.ts`).
   - **Delta Counter Coverage:** какие угрозы врага закрываются или перестают закрываться (антихил, анти-CC, анти-берст, пробитие резистов).
   - **Delta Build Efficiency & Budget:** изменение Build Efficiency Score, разницы в душах (стоимость билда) и прогнозируемого matchup Bayesian lift / WPA.
3. **Понятное объяснение "почему лучше/хуже":**
   - Наглядная панель дельт (`+18% EHP против Spirit`, `-1 600 душ`, `+1 антихил слот`, `Build Efficiency: 71 -> 86`) с выделением компромиссов (trade-offs).

### Архитектура и предварительный scope файлов
- `shared/analyzer/what-if.ts` (новый pure-модуль):
  - `evaluateBuildWhatIf(params)` - переиспользует `item-stats.ts`, `investments.ts`, `optimizer.ts` (EHP/shred) и предрасчитанные matchup-скоры из ответа `/api/match/[id]/analyze`.
  - Без сетевых запросов и без импортов Vue/Nuxt/Server.
- `shared/types/deadlock.ts`:
  - Типы `WhatIfBuildDiff`, `WhatIfMetricDelta`, `WhatIfCandidateOption`.
- `app/components/BuildWhatIfSandbox.vue` (новый компонент на базе `UiPanel`, `UiButton`, `UiBadge`, `UiInput`, `UiSelect`):
  - Сетка слотов с подсветкой измененных позиций, каталог/пикер замены с доступной клавиатурной навигацией (WCAG AA), панель сравнения "Факт vs What-If".
- `app/pages/match/[id]/index.vue`:
  - Интеграция песочницы (как отдельной вкладки `"Песочница"` или интерактивного режима внутри `"Сравнения билдов"` - финальный UX согласовать перед реализацией).
- `tests/analyzer/what-if.test.ts`:
  - Unit-тесты: нулевая дельта для исходного билда, рост EHP при добавлении Spirit/Bullet резиста, учет бюджета и инвестиционных порогов, корректная реакция на anti-heal / shred.

### Риски и точки согласования перед стартом Stage 4
- **Передача каталога предметов на клиент:** сейчас `/api/match/[id]/analyze` возвращает компактный срез метаданных; для полноценного поиска по всем предметам нужно аккуратно отдавать только нужные поля каталога (или отдельный кэшируемый `/api/catalog/items`), не раздувая SSR payload.
- **Синхронизация апгрейд-цепочек:** при замене компонента на его апгрейд (или наоборот) корректно считать стоимость разницы (upgrade cost) и не дублировать стаки одного компонента.
- **UX-размещение:** решить, должна ли песочница быть отдельной вкладкой `"What-If"` или встроенной кнопкой `"Проверить замену"` на карточках в `"Сравнении"`.

---

## Бэклог после Stage 4 (идеи для дальнейшего развития)

- **Профиль игрока по серии матчей:** агрегация 5-мерных оценок коучинга за последние 10-20 матчей игрока для выявления устойчивых привычек (например, системные ранние смерти на линии или хронический недобор статуй).
- **Сравнение таймлайна покупок по минутам:** интерактивный скраббер по ключевым минутам матча (5 / 10 / 15 / 20 / 25 мин) с показом спайков врагов и моментов, когда нужно было купить контр-слот.
- **Автокалибровка весов по патчу:** периодическая проверка распределения `BuildEfficiencyScore` и порогов коучинга на свежей выборке матчей текущего патча.
- **Экспорт/шаринг What-If билда:** кодирование измененных слотов в URL query-параметры для удобного обмена вариантом сборки.
