# LOCK+ - План реализации общего интерактивного обзора матча, оценок S+..F и детектора "Руинера"

> [!NOTE]
> Исторический план реализации. Актуальная терминология (`"Низкий импакт"` / `"Ключевые просадки:"`) и единая модель линейной декомпозиции вердиктов зафиксированы в `docs/ai/decisions.md` (`ADR-0004`).

Этот документ фиксирует уточненную (после аудита) архитектуру, математическую модель, политику работы с Deadlock API, UX-дизайн и точный план реализации общего обзора матча на странице `/match/[id]` (до выбора конкретного героя и с возможностью возврата к обзору).

---

## 1. Цели и границы задачи

### Цели
1. Заменить пустой плейсхолдер `"Выберите героя выше"` на `/match/[id]` полноценным интерактивным дашбордом матча.
2. Дать математически подтвержденный ответ на три главных вопроса после катки:
   - **Как прошла игра и где был перелом?** (кривая преимущества по душам на единой минутной сетке с carry-forward при ливе, сценарий матча, окно перелома, таймлайн Walker / Flex-слотов / Mid-Boss / Rejuvenator).
   - **Чего именно не хватило проигравшей команде для победы?** (ранжированные причины поражения с точными дельтами по объективам, дефициту Flex-слотов во времени, лейнингу 3 линий, источникам душ, хилу/антихилу, Hard CC и времени в таверне).
   - **Кто хорошо отыграл, а кто стал руинером?** (калиброванная шкала оценок `S+ .. F` и `10-99` с прозрачной 6-осевой расшифровкой, `MVP`, `SVP`, `"Ливер"` / `"Вышел после лива"` и прямой бейдж `"Руинер"` с конкретными числовыми доказательствами *"Почему руинер"*).
3. Сохранить существующий поток выбора героя -> детальный разбор билда / коучинга / угроз без регрессий и без деградации SSR TTFB.

### Вне скоупа (Out of Scope)
- Парсинг сырых `.dem` реплеев (работаем через JSON-эндпоинты `api.deadlock-api.com` и `assets.deadlock-api.com`).
- Добавление внешних библиотек графиков (Chart.js / ECharts) или Pinia - используем чистый доступный SVG (как `CoachingEconomyChart.vue`), `Ui*` примитивы и URL query state.
- Добавление E2E-фреймворков.

---

## 2. Источники данных Deadlock API (Гибридная модель)

### 2.1. Уже загружаемые данные (`/v1/matches/{match_id}/metadata`)
`fetchNormalizedMatch(id, signal)` в `server/utils/deadlock/match.ts` уже загружает и кэширует полные метаданные матча (TTL 10 мин):
- **Временные ряды всех 12 игроков (`statSnapshots`)**: `netWorth`, K/D/A, `creepKills`, `possibleCreeps`, `denies`, `playerDamage`, `playerDamageTaken`, `bossDamage`, `playerHealing`, `teammateHealing`, `healPrevented`, `damageMitigated`, `damageAbsorbed`, `playerBarriering`, разбивка `gold_*` по всем источникам, `goldDeathLoss`, `goldDenied`.
- **Детали смертей (`deathDetails`)**: `gameTimeS`, `timeToKillS`, `deathDurationS` (время в таверне), `killerSlot`, `deathPos`.
- **Матрица урона и контроля (`damageMatrix`, `stat_type` 0..7)**: pre-mitigation и mitigated урон, lethal, healing, heal prevented, combat regen, **Crowd Control в миллисекундах (`stat_type 6`)** по полному единому словарю `HARD_CC_NAMES` (Stun, Silence, Root, Fear, Sleep, Disarm, Tether) + `SOFT_CC_NAMES` (Slow).
- **Объективы и Mid-Boss (`objectives`, `midBoss`, `unlockedSlotsByTeam`)**: точные тайминги падения всех Guardian, Walker (разблокировка Flex-слотов 9 -> 12), Shrines, Patron, убийства Mid-Boss, клеймы и кражи Rejuvenator.
- **Поведенческая телеметрия (`customStats`, `buffs`)**: `unspentGoldMinutes`, `unspentApMinutes`, `heroHitRatePct`, `headshotRatePct`, `parrySuccess/Miss`, постоянные баффы со статуй.
- **Доизвлечение из уже полученного `metadata`**:
  - `players[].abandon_match_time_s` -> точное время лива игрока (для статуса `"Ливер"` и разделения первичного ливера vs safe-to-leave).
  - Опциональные `players[].mvp_rank` и `players[].accolades` (если присутствуют в payload; не являются жесткой зависимостью).

### 2.2. Внешние бенчмарки героев по рангу (1 глобально кэшируемый запрос + защита SSR)
- Используем **гибридный подход** с защитой от блокировки SSR и нестыковки единиц:
  - Основной источник: `clients.analytics.playerStatsMetrics({ bucket: 'hero', gameMode, minAverageBadge, maxAverageBadge, minUnixTimestamp, includeBuffMetrics: false })` (все герои сразу в 1 запросе; `includeBuffMetrics: false` избегает удвоения ClickHouse read-bytes; узкий ранговый коридор `[tierBadge, tierBadge + 19]` при наличии `averageBadge` с fallback на открытый `minAverageBadge`).
  - Единый типизированный резерв (если `playerStatsMetrics` недоступен или не содержит `*_per_min` ключей): `clients.analytics.gameStats({ bucket: 'hero', gameMode, minAverageBadge, maxAverageBadge, minUnixTimestamp })` - один запрос, возвращающий `avg_duration_s`, `total_matches`, `avg_net_worth`, `avg_player_damage`, `avg_boss_damage`, `avg_deaths`, `avg_damage_mitigated`, `avg_damage_absorbed`, `avg_heal_prevented`, `avg_player_healing`, `avg_self_healing`.
  - **Строгое соответствие единиц (`/min`)**:
    - Из `playerStatsMetrics` используются только метрики с подтвержденным `*_per_min` (или безразмерные отношения вроде `damage_per_soul`), либо поматчевые средние нормируются на `avg_duration_s / 60` из `gameStats(bucket: 'hero')`.
    - Если `std` для `/min`-метрики отсутствует (например, при работе через `gameStats`), `sigma_h` вычисляется детерминированно как `max(CV_metric * mu_h, minScale)` (или fallback на `z_lobby`).
  - **Кэширование и защита SSR**:
    - Успешные бенчмарки кэшируются в `BoundedTtlCache` на `2 часа`; при `429`/`503`/`504` ошибка не отравляет 2-часовой кэш (короткий cooldown `90с`).
    - В `server/api/match/[id].get.ts` подключен `AbortController` на `event.node.req.on('close')`, а ожидание `fetchHeroRoleBenchmarks` ограничено soft-бюджетом `2800 ms`: при превышении SSR мгновенно отдает обзор на робастной внутриматчевой математике (`usedHeroBenchmarks: false`), не блокируя рендер на 15с.
    - Вычисленный компактный `MatchOverviewSummary` кэшируется в `BoundedTtlCache` (`10 мин`, ключ `matchId:usedHeroBenchmarks`) и проходит проекцию через `server/utils/dto.ts`.

---

## 3. Математическая модель

### 3.1. Шесть ортогональных осей импакта игрока (Impact Score 10-99)

Все объемные показатели нормируются на длительность матча (`/min`) или на командную долю (`%`), чтобы 20-минутный и 50-минутный матчи оценивались в одной шкале. Общие хелперы экспортируются и переиспользуются между `match-ratings.ts`, `match-overview.ts`, `coaching.ts`, `coaching-laning.ts` и `threat-profile.ts` (`detectEffectiveLane`, `interpolateSnapshotAtTime`, `resolveGuardianOutcome`, `overlapsEnemyMidBossKill`, `computeItemChurn`, `computeLobbyUnspentMedians`, `extractPlayerGoldSources`, `classifyDeathZone`, `HARD_CC_NAMES`), чтобы цифры в Обзоре матча, Коучинге и Угрозах всегда совпадали:

1. **Линия (`laning`, 0-9 мин)**:
   - `laneDiffAt9m` (разница Net Worth против оппонентов по линии к 9:00 с учетом свапов через `detectEffectiveLane`)
   - Ранние смерти до 9:00 (`earlyDeaths`)
   - Исход Guardian на линии (`destroyed_first` / `lost_first` / `intact`) и `denies` к 9:00
   - Отключается в режиме Street Brawl (`gameMode === 4`) и в матчах короче `9 мин` (`durationS < 540`)
2. **Экономика (`economy`)**:
   - `netWorth / min`
   - Постоянные баффы со статуй (`permanentBuffsCount / min`, отключается в Street Brawl)
   - Штраф за аномальный запас не потраченных душ (`avgUnspentSouls` относительно медианы лобби) и потерю душ от частых продаж (`itemChurnLostSouls`)
3. **Боевой вклад (`combat`)**:
   - `playerDamage / min`
   - `damagePerSoul = playerDamage / max(1, netWorth)` (эффективность конвертации фарма в урон)
   - `killParticipationPct = (kills + assists) / max(1, teamKills)`
4. **Утилити и фронтлайн (`utility`)**:
   - Hard CC сек/мин (`damageMatrix stat_type 6`, полный набор `HARD_CC_NAMES`: Stun, Silence, Root, Fear, Sleep, Disarm, Tether)
   - `(teammateHealing + playerBarriering) / min`
   - `(damageMitigated + damageAbsorbed) / min`
   - `healPrevented / min`
   - Обеспечивает справедливую оценку саппортам, танкам и инициаторам (Mo & Krill, Ivy, Kelvin, Dynamo и др.).
5. **Макро и объекты (`objectives`)**:
   - `bossDamage / min` и `bossDamageSharePct`
   - Смягчение штрафа при стомп-поражении (`teamBossDamage < 12 000`), когда у команды физически не было окон на пуш
   - Отключается в режиме Street Brawl (`gameMode === 4`)
6. **Выживаемость и дисциплина (`survival`)**:
   - Взвешенная цена смертей вместо сырого `D`:
     - `deadTimeSharePct = sum(deathDurationS) / durationS`
     - `lateDeaths` (смерти после `20:00`)
     - `deathsBeforeEnemyObjective`: смерти, перекрывающие вражеский Mid-Boss (единая логика `overlapsEnemyMidBossKill`: `respawnTimeS >= destroyedTimeS && delta <= 70с`) ИЛИ за `<= 45с` (`PRE_OBJECTIVE_DEATH_WINDOW_S`) до падения союзного Walker/Shrine
     - `burstDeaths` (`TTK <= 3.5s` на вражеской половине через `classifyDeathZone`)
     - `goldDeathLoss / min`

### 3.2. Нормализация, ролевые веса и Team De-biasing

1. **Робастный внутриматчевый z-score с защитой от вырождения `MAD = 0` (`shared/utils/math.ts`):**
   - `scale = max(1.4826 * MAD, meanAD * 1.2533, minScale)`
   - `z_lobby = clamp((x - median) / scale, -3, +3)`
   - Для каждой метрики задан семантический пол `minScale` (например, `150` душ/мин для NW, `120` для `playerDamage/min`, `25` для `teammateHealing/min`, `1.5` для `hardCcSec/min`, `1.0` для счетчиков смертей), чтобы на разреженных метриках (где у `>= 50%` игроков значение `0`) малейшее отклонение не давало взрывных `±3.0σ`.
2. **Гибридная калибровка по герою:**
   - При наличии геройского бенчмарка `(mu_h, sigma_h)` с достаточной выборкой (`matches >= 30`) и совпадающими единицами `/min`:
     `z_hero = clamp((x - mu_h) / max(sigma_h, minScale), -3, +3)`
     `z_metric = 0.60 * z_hero + 0.40 * z_lobby`
   - Без бенчмарка (fallback): `z_metric = z_lobby`.
3. **Team De-biasing (защита от несправедливого занижения проигравшей стороны):**
   - Для зависимых от исхода метрик (`netWorth/min`, `deadTimeSharePct`, `bossDamage/min`) используется смесь `55%` общематчевого z-score и `45%` z-score внутри своей команды (при размере команды `>= 3`).
4. **Адаптивные ролевые веса (`sum = 1.0`, без самооправдания провала):**
   - Профиль роли (`carry` / `frontline` / `support` / `balanced`) определяется детерминированно из `CatalogHero` (`heroType`, `tags`, `kit.baseMaxHealth`, `kit.hasHighSustainKit`, `kit.hasHardCcKit`) + **структуры инвестиций билда** (`weapon` / `vitality` / `spirit` доли), но НЕ по провальному урону/фарму в матче (чтобы плохо сыгравший керри не переклассифицировался в саппорта и не завышал себе оценку).
   - При отключении `laning` (Street Brawl или `< 9 мин`) и/или `objectives` (Street Brawl) их веса пропорционально перераспределяются между активными осями.
5. **Перевод в балл `10..99` и буквенный рейтинг `S+ .. F` (с компенсацией сжатия дисперсии):**
   - Композитный z-score перенормируется на ожидаемое СКО суммы взвешенных осей `sigma_comp = sqrt(Σ w_i^2 + 2 * 0.30 * Σ_{i<j} w_i * w_j)` -> `Z_norm = clamp(Z_composite / max(0.45, sigma_comp), -2.8, +2.8)`.
   - Центрирование `Z_norm = 0` точно в середине `B`: `score = clamp(round(56 + 16 * Z_norm), 10, 99)`.
   - Шкала:
     - `S+`: `>= 90`, `S`: `84-89`, `S-`: `79-83`
     - `A+`: `74-78`, `A`: `69-73`, `A-`: `64-68`
     - `B+`: `59-63`, `B`: `54-58` (норма матча/ранга), `B-`: `49-53`
     - `C+`: `44-48`, `C`: `39-43`, `C-`: `34-38`
     - `D`: `26-33`, `F`: `< 26`
   - Каждый рейтинг сопровождается массивом **доказательств (`factors`)**: топ положительных и отрицательных факторов для отображения в `UiPopover`.

### 3.3. Вердикты игроков: `MVP`, `SVP`, `"Ливер"`, `"Вышел после лива"` и `"Руинер"`

- **`MVP`**: #1 по `score` в победившей команде (`score >= 65` и не первичный `"Ливер"`).
- **`SVP`**: #1 по `score` в проигравшей команде, если `score >= 62` или отрыв от медианы своей команды `>= +8` баллов (и не первичный `"Ливер"`).
- **Разделение раннего лива (защита от safe-to-leave каскада)**:
  - Пусть `earliestAbandonS` - минимальный `abandonMatchTimeS > 0` среди всех игроков матча с `durationS - abandonMatchTimeS > 60`.
  - **`"Ливер"`** (первичный): `abandonMatchTimeS > 0`, `durationS - abandonMatchTimeS > 60` и `abandonMatchTimeS <= earliestAbandonS + 60` -> автоматический критический руин-фактор (`"Руинер"`).
  - **`"Вышел после лива"`** (safe-to-leave): `abandonMatchTimeS > earliestAbandonS + 60` -> нейтральный статус, НЕ вешает ярлык `"Руинер"` автоматически.
- **`"Руинер"`** (прямая пометка + обязательный блок *"Почему руинер"*):
  - Выставляется **только** в матчах с размером команды `>= 3` при выполнении одного из условий:
    1. Игрок является первичным **`"Ливером"`**;
    2. Стандартный кандидат (`score <= 48`, отставание от медианы своей команды `<= -7` баллов) и подтверждено `>= 2` независимых триггера руина;
    3. Явный выброс проигравшей команды (`isLosingOutlier`: `score <= 50`, отставание от медианы своей команды `<= -9` баллов) и подтвержден `>= 1` триггер руина.
  - Триггеры (в Street Brawl / матчах `< 9 мин` триггеры линии и объектов автоматически исключаются):
    - **Таверна / фид перед объектами**: `deadTimeSharePct >= 15%` (и `>= 1.35x` медианы команды), либо тяжелый фид (`deaths >= 6` и `deaths >= kills + assists + 3`), либо `>= 2` смерти перед вражеским Mid-Boss / падением Walker'а / Shrine;
    - **Провал линии** (только стандартный режим, `durationS >= 540`): `laneDiffAt9m <= -900` душ и `>= 1` ранняя смерть до 9:00 (или `>= 2` ранние смерти и `laneDiffAt9m <= -500`);
    - **Нулевой вклад в бой и карту**: `damageSharePct < 12%`, `(killParticipationPct < 35% || isBrawlMode || bossDamageSharePct < 8%)` и вклад в утилити не выше медианы команды;
    - **Якорь экономики / фид душами**: `netWorth < 0.84 * teamMedianNetWorth` ИЛИ крупнейшие потери душ на смертях (`goldDeathLoss >= 1.4x` медианы команды и `>= 1 000`) / хронический недотрат (`avgUnspentSouls >= lobbyMedian + 800`).
  - Разрешено выделять `0`, `1` или `2+` подтвержденных `"Руинеров"` (в т.ч. в победившей команде, если игрок действительно провалил игру относительно тиммейтов); `MatchVerdictPanel.vue` аккуратно рендерит всех подтвержденных руинеров с индивидуальным списком `ruinReasons` (2-4 конкретных факта с цифрами).

### 3.4. Движок выводов `"Чего не хватило для победы"` (`match-overview.ts`)

Детерминированный разбор сравнивает обе команды по макро-осям и формирует ранжированный список **Топ 3-4 причин** для каждой из команд (переключение перспективы в UI):

1. **Кривая `ΔNW(t)` на единой сетке, сценарий матча и переломное окно (`turningPoint`)**:
   - Единая минутная сетка `t = 0, 60, 120, ..., durationS` с линейной интерполяцией внутри диапазона снэпшотов каждого игрока и **carry-forward последнего известного `netWorth`** после последнего снэпшота (исключает фальшивый обвал на `-20k` при ливе игрока).
   - Сценарий: `snowball` / `comeback` (пик проигравшей команды `>= +5 000`) / `close_late` (разрыв в пределах `±5 000` до 20:00).
   - Крупнейший отрицательный отрезок `[t_start -> t_end]` (окно 2-5 мин) с привязкой событий (смерти, падение Walker'ов, Mid-Boss).
2. **Объективы и дефицит Flex-слотов** (скрывается в Street Brawl):
   - Счет по Guardian / Walker / Shrines, командный `bossDamage`, точный интеграл времени (`flexSlotDeficitMin`), в течение которого команда играла с меньшим числом Flex-слотов (из `objectives` с `kind === 'walker'`).
3. **Mid-Boss и Rejuvenator** (скрывается в Street Brawl):
   - Убийства Mid-Boss, клеймы, кражи Rejuvenator и конкретные смерти в окне `overlapsEnemyMidBossKill`.
4. **Лейнинг 3 линий (0-9 мин)** (скрывается в Street Brawl и матчах `< 9 мин`):
   - Сводка по каждой активной линии (с корректным разнесением свапов и именами из `catalog.lanes`): разница душ команды на линии к 9:00, ранние смерти, исход Guardian.
5. **Утечка экономики по источникам**:
   - Сравнение обеих команд через общий `extractPlayerGoldSources`: волны крипов/орбы, нейтралы, киллы/ассисты, объекты, ящики/урна, потери на смертях, денаи, постоянные баффы.
6. **Боевой баланс**:
   - Командный урон по героям, эффективный отхил против `healPrevented`, разрыв по Hard CC (`HARD_CC_NAMES`) и суммарное время команды в таверне (включая поздние смерти `> 20:00`).

---

## 4. UI / UX интеграция (строго по `docs/design-system.md`)

Все компоненты используют семантические токены `_tokens.scss` (включая добавленные `--color-team-amber-soft` / `--color-team-sapphire-soft`), `@container` queries, BEM (`nesting <= 3`), `@lucide/vue`, `formatTeamName()` + `<TeamLogo>` (Hidden King / Archmother) и примитивы `UiPanel`, `UiBadge`, `UiSegmented`, `UiStat`, `UiMeter`, `UiPopover`, `UiButton`.

1. **`MatchRoster.vue` (доступная структура без вложенных `<button>`)**:
   - В полном режиме каждый `<li>` разделен на контейнер `.match-roster-player-row` с двумя **соседними** контролами: основная кнопка выбора героя + соседний блок оценки (`S+..F`, `MVP`/`SVP`/`Руинер`/`Ливер`) с `UiPopover` (6 осей + причины).
   - В компактном режиме (`compact` в сайдбаре `300px`) внутри пилюль показывается только компактная неинтерактивная буква оценки (без поповера).
2. **`MatchVerdictPanel.vue` (блок итогов и выводов матча)**:
   - Заголовок со сценарием матча и переломным окном.
   - Полоса ключевых ролей: `MVP`, `SVP`, и (если подтверждены) карточки **`Руинер`** (0, 1 или 2+) с явным списком *"Почему руинер"* (клик по карточке открывает разбор этого игрока).
   - Сравнительная полоса команд (`<TeamLogo>`, `UiStat`, `UiMeter`) и ранжированный список **"Чего не хватило [Команде] для победы"** (3-4 вывода с цифрами; переключатель стороны через `UiSegmented`).
3. **`MatchTimelineChart.vue` (доступный интерактивный SVG-график)**:
   - Переключатель видов (`UiSegmented`):
     - `Ход матча (души)` - двусторонний график `ΔNW(t)` (`Hidden King` вверх / `Archmother` вниз) с маркерами Walker'ов, Mid-Boss, краж Rejuvenator, подсветкой окна перелома и клавиатурным crosshair (`ArrowLeft/Right`, `Home/End`).
     - `Линии (0-9м) и экономика` (в Street Brawl - `Экономика по источникам`) - сводка активных линий к 9:00 + сравнение источников душ команд.
4. **`MatchScoreboard.vue` (доступная сортируемая таблица 12 игроков)**:
   - Переключатель групп колонок (`UiSegmented`): `Рейтинг (6 осей)` | `Бой и CC` | `Линия и экономика` | `Объективы и таверна` (в Street Brawl скрываются неприменимые колонки).
   - Доступная разметка: `<div role="region" tabindex="0">` с горизонтальным скроллом, `<th scope="col" :aria-sort>`, `<button type="button">` выбора героя внутри ячейки героя (без кликабельного `<tr>`), `UiPopover` в ячейке рейтинга.
5. **Интерактивный реплей матча (ленивый эндпоинт `GET /api/match/[id]/replay`)**:
   - Тяжелые данные реплея (`match_paths`, хронология покупок/продаж/прокачки/убийств и поминутные состояния игроков) вынесены из `/api/match/[id]` в отдельный ленивый клиентский эндпоинт `server/api/match/[id]/replay.get.ts`, чтобы не раздувать SSR payload `__NUXT_DATA__`.
   - Декомпозиция UI: `MatchReplayPanel.vue` (полоса 12 игроков и транспорт) + `MatchReplayMap.vue` (миникарта, линии, объекты и токены героев) + `MatchReplayTabs.vue` (вкладки `События`, `Статистика`, `Души`).
6. **Навигация на `app/pages/match/[id]/index.vue`**:
   - При `!selectedAccountId`: `MatchRoster` -> `MatchVerdictPanel` -> `MatchTimelineChart` -> `MatchReplayPanel` (ленивая клиентская загрузка) -> `MatchScoreboard`.
   - При `selectedAccountId !== null`: в `.workspace__rail` (над `MatchHeroDossier`) кнопка `"Обзор матча"`, сбрасывающая и `?player`, и `?tab` из `route.query`.

---

## 5. Точный охват файлов (Execution Scope)

### Изменяемые файлы
1. `docs/match-overview-plan.md`, `docs/ai/decisions.md` - актуализация плана и принятие `ADR-0001` / `ADR-0002`.
2. `shared/types/deadlock.ts` - типы обзора матча, рейтингов, таймлайна, линий, бенчмарков героев; расширение `MatchPlayer` (`abandonMatchTimeS`, `mvpRank`, `accolades`) и `MatchRosterResponse` (`overview`).
3. `shared/constants/analysis-thresholds.ts` - шкала `S+..F`, пороги `MVP`/`SVP`/`Руинер`, веса ролей, `PRE_OBJECTIVE_DEATH_WINDOW_S`, `MID_BOSS_DEATH_WINDOW_S`, `SAFE_TO_LEAVE_GRACE_S`, `HARD_CC_NAMES`, `SOFT_CC_NAMES`.
4. `shared/utils/math.ts` - добавление `computeMean`, `computeMad`, `computeRobustZ`.
5. `shared/analyzer/coaching.ts`, `shared/analyzer/coaching-laning.ts`, `shared/analyzer/threat-profile.ts` - экспорт общих хелперов (`resolveGuardianOutcome`, `overlapsEnemyMidBossKill`, `computeItemChurn`, `computeLobbyUnspentMedians`, `extractPlayerGoldSources`, `classifyDeathZone`) и переиспользование `HARD_CC_NAMES` из `analysis-thresholds.ts`.
6. `server/utils/deadlock/match.ts` - извлечение `abandon_match_time_s` (и опциональных `mvp_rank` / `accolades`).
7. `server/utils/deadlock/analytics.ts` - добавление `fetchHeroRoleBenchmarks` (`playerStatsMetrics(bucket="hero")` + единый резерв `gameStats(bucket="hero")`, TTL 2ч, short cooldown 90с на ошибках, `withClickhouseSlot`, `CancellableInFlightMap`).
8. `server/utils/dto.ts` - добавление `projectMatchOverview` для гарантии компактного HTTP/SSR DTO.
9. `server/api/match/[id].get.ts` - проброс `AbortSignal`, soft timeout `2800ms` на бенчмарки, `BoundedTtlCache` для `overview`, возврат `overview` в `MatchRosterResponse`.
10. `app/assets/scss/_tokens.scss` - добавление `--color-team-amber-soft`, `--color-team-amber-border`, `--color-team-sapphire-soft`, `--color-team-sapphire-border`.
11. `app/components/ui/Popover.vue` - поддержка `triggerVariant?: 'icon' | 'auto'` и `wide?: boolean` для бейдж-триггера и 6-осевой расшифровки.
12. `app/widgets/match/MatchRoster.vue` - перестройка `<li>` на соседние `<button>` и `UiPopover`, отображение `S+..F` и ролей.
13. `app/pages/match/[id]/index.vue` - интеграция виджетов обзора матча и кнопки возврата `"Обзор матча"` в `.workspace__rail` с очисткой `?player` и `?tab`.

### Новые файлы
1. `shared/analyzer/match-ratings.ts` - чистая математика 6-осевого рейтинга, робастных z-scores, гибридной калибровки, ролевых весов, `MVP`/`SVP`/`Ливер`/`Вышел после лива`/`Руинер` + `ruinReasons`.
2. `shared/analyzer/match-overview.ts` - чистый анализ хода матча, кривой `ΔNW(t)` с carry-forward, окна перелома, 3 линий, дефицита Flex-слотов, Mid-Boss, источников душ, боевого баланса и выводов `"Чего не хватило для победы"`.
3. `app/widgets/match/MatchVerdictPanel.vue` - панель итогов, ключевых игроков (включая 0/1/2+ `"Руинеров"`) и причин поражения.
4. `app/widgets/match/MatchTimelineChart.vue` - доступный интерактивный SVG-график `ΔNW(t)`, событий, 3 линий и источников душ.
5. `app/widgets/match/MatchScoreboard.vue` - доступная сортируемая таблица 12 игроков с переключением групп колонок.
6. `tests/analyzer/match-ratings.test.ts` - unit-тесты рейтинга, `MAD=0`, ролевых весов, team de-biasing, `S+..F` распределения, safe-to-leave, `"Руинера"` и Street Brawl.
7. `tests/analyzer/match-overview.test.ts` - unit-тесты кривой `ΔNW(t)` с ливером, сценариев матча, окна перелома, дефицита Flex-слотов, краж Rejuvenator, смертей перед Mid-Boss и Street Brawl.

---

## 6. Верификация

Перед завершением все проверки MUST пройти без ошибок:
- `nuxt typecheck` (`vue-tsc`)
- `eslint .`
- `stylelint "app/**/*.{scss,vue}"`
- `vitest run`
- `nuxt build`
