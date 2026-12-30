# Математический, доменный и UX-аудит аналитики `LOCK+` (Deadlock Mechanics, API & Math Audit)

## 1. Audit Metadata & Executive Summary

- **Target**: Полный аналитический конвейер `LOCK+` (`shared/analyzer/*`, `shared/constants/analysis-thresholds.ts`, `shared/utils/math.ts`, `app/services/deadlock/*`, `app/pages/match/[id]/index.vue`, `app/widgets/{match,coaching,threats,build}/*`).
- **Date**: 2026-12-31
- **Profile / Criteria**: `full` фокус на математическую корректность, доменную достоверность механик Deadlock, использование Deadlock API (`deadlock_api_client`), разнообразие/полезность советов и когнитивную нагрузку UX (`C01`-`C09`, `C16`).
- **Mode**: Consulting Mode (read-only аудит; исходный код не изменялся).
- **Detected Stack**: Nuxt `4.7.1` (`ssr: false`), Vue `3.5.48`, TypeScript `6.0.3` (`strict: true`), `deadlock_api_client` (OpenAPI 0.1.0, build 6711+ models), Vitest `5.1.2`.

### Executive Summary

- **Counts by Severity**: Critical: `3`, High: `12`, Medium: `7`, Low: `3`, Informational: `0` (всего `25` находок).
- **Counts by Finding Type**: Confirmed Defect: `21`, Potential Risk: `2`, Assumption: `1`, Improvement Suggestion: `1`.
- **Главный вывод**: Базовая архитектура `LOCK+` уже впечатляюще сильна (есть деконфаундированный `itemWpaStats`, фазовый `itemFlowStats`, Empirical Bayes, мультипликативный расчет резистов и антихила, 6-осевой рейтинг с линейной атрибуцией `deltaPts`, детектор свапов линий). Однако из-за **пяти системных классов дефектов** советы и оценки теряют точность и разнообразие:
  1. **Новогодние / Broker / Disabled / Street Brawl T5 предметы ломают конвейер насквозь**: `catalog.ts` игнорирует `disabled`, `corrupted_info`, `shop_version`, `hero`/`heroes`, а 10 файлов анализатора применяют несогласованные фильтры `shopable`/`cost > 0`/`tier`. В результате 67 бесплатных новогодних предметов The Broker (4 доп. слота) и T5 предметы Street Brawl (`cost: 9999`) ломают лимит 9-12 слотов, бюджет оптимизатора, инвесты 4.8k, EHP, `itemChurn` и даже могут попадать в рекомендации.
  2. **Смещения статистических оценщиков**: в `matchup-bayes.ts` вычитается общий WR предмета вместо базового винрейта героя против конкретного врага (парадокс Симпсона: сильные контр-предметы против тяжелого матчапа получают отрицательный `vsDelta`); в state-conditioned WPA `Math.hypot` занижает SE до 29% из-за корреляции подмножества и надмножества; в `optimizer.ts` синергия пар центрирована вокруг `0.5` вместо винрейта героя; в Street Brawl во все ClickHouse-запросы передается неподдерживаемый `minAverageBadge`, а `resolveFlowMaxColumn` отбрасывает раунды 2-5.
  3. **Искусственное "притяжение к шаблону" в рекомендациях билда**: тройное усиление популярности (`corePrior` + `viability` + `synergy`), голодание пула контров (всего 8 слотов на 8 категорий угроз), жесткий потолок в 4 Vitality-слота и рассинхрон порогов между `threat-profile.ts` и `candidate-pool.ts` делают билды однотипными и глушат нишевые контр-предметы (`Curse`, `Metal Skin`, `Decay`, `Knockdown`, `Unstoppable`).
  4. **Перекосы в рейтинге и коучинге**: `match-ratings.ts` не нормализует дисперсию подметрик `utility` и не учитывает `spiritShare`/`mystic` в роли `carry`; `classifyAbandons` клеймит "руинерами" невиновных тиммейтов из 60-секундного окна Safe-to-Leave; `coaching-combat.ts` сравнивает hero-only `HeroHitRate` (~30-40%) с all-target `accuracy` (~55-65%); `coaching.ts` отбрасывает почти все реальные мета-ордеры прокачки скиллов (`Set.size === 4`); `includeBuffMetrics: true` удваивает цену ClickHouse-запроса ради полей, которые нигде не читаются.
  5. **Когнитивная перегрузка и потеря уже вычисленной персонализации**: на экране досье одновременно показаны две конфликтующие 6-осевые шкалы (`56/99` в левой панели и `68-74/100` в Коучинге), на вкладке `Билд и закупка` рендерится до 28 карточек и 28 поповеров, `ThreatInsights` дословно дублирует карточки из `Коучинга`, а уже рассчитанные персональные сигналы (`habitContext` "Системно vs Разовый сбой", `impactLabel`, `recommendedUnlockOrder`) вообще не выводятся в UI.

---

## 2. Доменная база Deadlock & аудит возможностей `deadlock_api_client`

### 2.1 Актуальные механики Deadlock, критичные для математики

1. **Карта (3 линии), души и лайн-фаза (0-9 мин)**:
   - Стандартный матч идет на 3 линиях (6v6), души с крипов делятся между ближайшими союзниками (наземные + летящие сферы с механикой confirm/deny; Heavy Melee мгновенно забирает сферу).
   - Ключевые тайминги макро-экономики: Bridge Buffs (`5:00`), Sinner's Sacrifice (слот-машины, активируемые Heavy Melee, `8:00`), Soul Urn (`10:00`, с динамической точкой сдачи в пользу отстающей команды), Mid-Boss & Rejuvenator (`10:00`, 3 командных ревайва, усиленные крипы, похищение кристалла через Heavy Melee).
2. **Слоты, активки, апгрейды и инвестиционные пороги**:
   - **9 базовых слотов** (универсальных, без жесткой привязки к цвету) + до **3 Flex-слотов** за разрушение вражеских Walkers (максимум 12 слотов).
   - **Лимит активных предметов**: максимум **4 активных предмета** (слоты Z/X/C/V) в обычном матче (5-й временный слот существовал только во время ивента The Broker).
   - **Инвестиционные пороги (Shop Rework)**: 800, 1 600, 2 400, 3 200, **4 800 (главный спайк)**, 7 200, 9 600, **16 000**, 22 400, 28 800 душ в одной ветке. Продажа вне магазина возвращает 50% стоимости; отмена покупки в магазине (undo) возвращает 100%.
   - **Способности (AP 1 / 2 / 5)**: 32 очка за матч (8 AP на полный макс одной способности), получаемые через Boons по порогам душ. Большинство героев берут минимум один T1-апгрейд за 1 AP до открытия ультимейта на 3 000 душ.
3. **Боевая физика**:
   - **Резисты (Bullet / Spirit / Melee)** складываются **мультипликативно**: $R_{\text{total}} = 1 - \prod_i (1 - r_i)$. В терминах EHP каждый дополнительный предмет с резистом $r$ дает одинаковый мультипликатор $1/(1-r)$ (линейный рост EHP, без "убывающей отдачи" по выживаемости).
   - **Снижение резистов (Shred)** работает аддитивно и может уводить резист в минус (усиливая урон), тогда как **Armor Piercing Rounds** (`upgrade_aprounds`) **игнорирует только положительный резист** и дает `0%` прибавки по цели с `0%` резиста.
   - **Антихил** складывается **мультипликативно**: $H_{\text{red}} = 1 - \prod_i (1 - h_i)$; одинаковые предметы от разных союзников не стакаются.
   - **Парирование (Parry)**: отражает Heavy Melee, станит атакующего, лечит и усиливает ответный ближний бой (`Rebuttal`).
4. **Новогодний ивент "Holiday Greetings from NYC" (The Broker) и Build 6711+ Corrupted Items**:
   - **67 бесплатных праздничных предметов The Broker**: открываются по таймерам `7:00` (T1), `14:00` (T2), `21:00` (T3), `28:00` (T4) в стандартных матчах (и 56 из 67 - в Street Brawl), стоят **0 душ в игре**, помещаются в **4 выделенных слота The Broker** (поверх 9-12 обычных слотов!) и несут **рандомизированные дебаффы** (штрафы к HP, урону, КД, стамине).
   - **Corrupted Items (The Broker, build 6711+)**: порча существующего T3/T4 предмета (`upgrade_info & (1 << 23)`). В `player.items` это отражается двумя строками с одним `item_id`: старая строка получает `sold_time_s = T_corrupt`, новая строка получает `game_time_s = T_corrupt, sold_time_s = 0, isCorrupted = true`.
   - **Street Brawl (`gameMode === 4`)**: 4v4 раундовый аркадный режим без рангов (`averageBadge = null`), с фиксированной выдачей золота/драфтом по раундам и предметами Tier 5 (`cost = 9999`), без лайнинга и классических объективов.

### 2.2 Возможности `deadlock_api_client`, которые сейчас не используются или используются не полностью

| Эндпоинт / поле `deadlock_api_client` | Текущий статус в `LOCK+` | Ценность для точности аналитики |
| :--- | :--- | :--- |
| `ItemWpaStats.standard_error` (`item-wpa-stats.d.ts:40`) | Отбрасывается в `analytics.ts:138-146` | Убирает хрупкую обратную оценку SE через `(wpa - wpaLow - 0.35) / 1.96` |
| `HeroCountersStats` (`analytics.heroCountersStats`) | **Не используется** | Дает базовый $P(\text{Win} \mid H, E)$ для устранения парадокса Симпсона в `matchup-bayes.ts` |
| `ItemFlowStats.leave_one_out` (`item-flow-leave-one-out.d.ts`) | **Не используется** | Эмпирический вклад каждого предмета в конкретный билд-путь прямо из ClickHouse |
| `Upgrade.disabled`, `corrupted_info`, `hero`, `heroes`, `shop_version` (`upgrade.d.ts:29-55`) | Игнорируются в `catalog.ts:313-332` | Мгновенно изолирует новогодние/выведенные/геройские/порченые предметы |
| `ItemStats` params: `maxBoughtAtS`, `corruptedItems`, `enhancedItems` | Не передаются (`analytics.ts:436-487, 878-888`) | Очищает `laneItemStats` от лейтовых покупок и разделяет обычные/enhanced предметы в Brawl |
| `GenericData` (`generic-data.d.ts`) | **Не используется** | Официальные таблицы `item_price_per_tier`, `corrupted_penalties`, `rejuv_params`, `street_brawl`, `trooper_kill_gold_share_frac` |
| `PlayerStatsMetrics.permanent_buffs_per_min` / `first_permanent_buff_time_s` | Запрашиваются с 2x ценой (`includeBuffMetrics: true`), но **не читаются** | Либо использовать вместо 30-мин экстраполяции в `coaching.ts:487`, либо отключить и сэкономить ~50% ClickHouse read-bytes |
| `gold_sources` IDs `>= 13`, `goldTeamBonus`, `comebackGold`, `power_up_buffs.pickup_times_s` | Отбрасываются или не читаются (`match-normalizer.ts:550-698`) | Закрывает учет праздничных и итемных источников золота (`Charity Kettle`, `Goose Egg`, `Trophy Collector`, `Cultist Sacrifice`) и тайминга статуй |

---

## 3. Root-Cause Deep Dive: почему новогодние предметы (The Broker) ломают аналитику

В `shared/generated/local-assets.json:281-598` уже синхронизировано **~67 новогодних предметов The Broker** (`upgrade_christmas_*`, `upgrade_santas_sleigh`, `upgrade_scrooges_ledger`, `upgrade_goose_egg`, `upgrade_naughty_list`, `upgrade_charity_kettle`, `upgrade_white_elephant_gift`, `upgrade_advent_calendar`, `upgrade_snow_*` и т.д.). Они ломают аналитику сразу в **четырех точках разрыва**:

1. **Слепой импорт в `app/services/deadlock/catalog.ts:313-332`**:
   - `buildCatalogItems` не читает `Upgrade.disabled`, `shop_version`, `corrupted_info`, `hero`/`heroes` и не помечает event/Broker-предметы. Любой предмет с `shopable: true` (даже если `disabled: true` после 25 декабря или `cost === 0`) попадает в общий каталог как обычный магазинный апгрейд.
2. **Асимметрия фильтров `shopable` vs `cost > 0` между модулями**:
   - **Если у новогоднего предмета `shopable: true, cost === 0`**: `scanActualInventory` (`recommend-build.ts:126`), `evaluateActualBuild` (`build-evaluator.ts:191`), `investments.ts:103`, `orchestrator.ts:166` и `coaching.ts:395` **включают** его (раздувая инвентарь до **16 слотов** и ломая `targetSlots` даже при 0 снесенных Walkers), а `candidate-pool.ts:732` **исключает** (`item.cost <= 0`). В итоге `calibrateBaseMaxHealth` вычитает его HP, а `computeSubsetEhp` не возвращает обратно (двойной штраф по EHP), LOO возвращает `null`, а `evaluateActualBuild` вешает на бесплатный подарок вердикт `'replace'` (`"T1 слот остался до лейта"`).
   - **Если у новогоднего предмета `shopable: true` и унаследованный от KV3-базы `cost > 0` (`800/1600/3200/6400`)**: в `actualInventoryCost` и `budget` добавляется до **+12 000 фантомных душ**, которых игрок не тратил; `investments.ts` рисует ложные пороги `4.8k`/`16k`; `actualOwnedIds` из 16 предметов соревнуется в `scoreItemSubset` против 12-слотового `recommendedBuild` (получая `+1.0` лишнего `slotFillBonus` и завышая `utilityRatio` до `100%`); а `candidate-pool.ts:732` допускает эти предметы в `searchPool` и **рекомендует их к покупке**.
   - **Если у новогоднего предмета `shopable: false`**: он исчезает из `BuildComparison` и `ThreatEnemyItems`, но продолжает учитываться в `threat-profile.ts:132-136, 668-677` (`getFinalOwnedItemIds` / `computePlayerCombatEhp`), создавая расхождение EHP между левой панелью и вкладкой угроз.
3. **Загрязнение 30-дневной статистики ClickHouse (`analytics.ts`)**:
   - `analytics.ts` возвращает все `item_id` без фильтрации по актуальному каталогу. Бесплатные Broker T3 (с 21:00) и T4 (с 28:00) предметы имеют экстремальный survivorship bias и бесплатную силу в доп. слоте. Они завышают `baselineSampleMatches` в `recommend-build.ts:344-347` (искажая `pickRate` всех остальных предметов) и искажают `itemStats`/`itemPermutationStats`.
4. **Двойная запись Broker Corruption (`CORRUPTED_UPGRADE_INFO_BIT = 1 << 23`)**:
   - При порче предмета `X` в `t2` старая запись (`t1`) получает `sold_time_s = t2`, новая получает `game_time_s = t2, isCorrupted = true`.
   - `evaluateActualBuild` (`build-evaluator.ts:187-226`) берет `boughtAtS = t2` вместо `t1` -> **ложные предупреждения** `"Антихил куплен поздно (23:00)"` в `advice.ts:273-289, 318-337`, неверная стадия `'late'` в `BuildComparison`, фейковая пара `"Продал X"` + `"Купил X"` в `match-interactions.ts:123` и ложный `soldMidGameTags` в `recommend-build.ts:138`.
   - Новогодние золотогенерирующие предметы (`Charity Kettle`, `Golden Goose Egg`, `Naughty List`, `Scrooge's Ledger`, `Six Geese A Laying`) имеют `gold_sources` IDs `>= 13`, которые целиком отбрасываются в `match-normalizer.ts:550-584`.

---

## 4. Детальный реестр находок (C01-C16, откалибровано по Severity / Finding Type / Confidence)

### [Critical] Неизолированные новогодние / Broker / Disabled / Corrupted предметы ломают весь билд- и коучинг-конвейер
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C03 Regression / C04 Code Quality
- **File & Location**: `app/services/deadlock/catalog.ts:313-332`, `shared/analyzer/recommend-build.ts:124-175`, `shared/analyzer/build-evaluator.ts:44-55, 183-236`, `shared/analyzer/candidate-pool.ts:732`, `shared/analyzer/investments.ts:94-108`, `shared/analyzer/coaching.ts:395-436`, `shared/analyzer/match-interactions.ts:109-135`, `shared/analyzer/advice.ts:273-337`
- **Evidence**: `catalog.ts:313-332` не читает `Upgrade.disabled`, `shop_version`, `corrupted_info`, `hero`/`heroes`; `recommend-build.ts:126` и `build-evaluator.ts:191` проверяют только `catItem.shopable` без `cost > 0` и без отделения 4 слотов Broker; `evaluateActualBuild` берет `gameTimeS` порченой копии (`t2`), а `advice.ts:273, 318` сравнивает его с порогом `1320s`/`1500s`.
- **Explanation**: Смешение обычных 9-12 платных слотов с 4 бесплатными ивентовыми слотами The Broker, выведенными предметами (`disabled: true`) и порчеными предметами (`isCorrupted`) разрушает базовые инварианты бюджета, слотов, EHP, инвестов и тайминга покупок.
- **Impact**: В матчах зимнего ивента и с Broker corruption игрок получает нереалистичный 12-слотовый/раздутый по бюджету билд, рекомендации неактуальных ивентовых предметов, ложный штраф `"Антихил куплен поздно"`, неверные инвесты `4.8k` и фейковые продажи в реплее.
- **Recommendation**: В `catalog.ts` ввести явную классификацию `CatalogItem` (`disabled`, `isEventOrBroker`, `isStandardShopItem = shopable && !disabled && cost > 0 && tier <= 4 && !heroRestricted && !isBrokerItem`, `corruptedInfo`); использовать единый предикат `isStandardShopItem` во всех слот/бюджет/инвест/кандидат-модулях, отображать новогодние/Broker/порченые предметы в отдельной компактной секции (без влияния на 9-12 слотовый бюджет), а в `build-evaluator.ts` брать `boughtAtS` из `actualBuyTimeMap` (первая покупка `t1`).

---

### [Critical] В режиме Street Brawl (`gameMode === 4`) ломаются ClickHouse-запросы, фазовые колонки и стоимость T5 (`9999`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C03 Regression / C08 Project Agreements
- **File & Location**: `app/services/deadlock/analytics.ts:436-565, 642, 1089-1132`, `app/services/deadlock/orchestrator.ts:127, 264`, `shared/analyzer/recommend-build.ts:159, 287-295, 353-356`, `shared/analyzer/candidate-pool.ts:206, 696-701`, `shared/analyzer/off-meta.ts:92`, `shared/analyzer/match-ratings.ts:557-582`, `shared/analyzer/coaching-laning.ts:428-514`
- **Evidence**:
  1. OpenAPI (`analytics-api.d.ts:154`): `minAverageBadge` `"Only works for game_modes with badge data (e.g. normal, not street_brawl)"`, но `orchestrator.ts:127` подставляет `DEFAULT_FALLBACK_MIN_BADGE = 71`, и `analytics.ts` шлет его во все запросы Street Brawl.
  2. `resolveFlowMaxColumn(match.durationS)` (`recommend-build.ts:287-295`) трактует колонки раундов `0..4` как минуты обычного матча (`< 600s -> 0`), выбрасывая раунды 2-5.
  3. T5 предметы со стоимостью `9999` раздувают `budget`, `investments`, `off-meta` (`9999 >= 9600`), при этом `candidate-pool.ts:206` отбрасывает `item.tier > 4`.
  4. `match-ratings.ts:557-582` перераспределяет вес `laning`/`objectives` так, что `economy` становится `32.4%` оценки керри в режиме с фиксированными раундовыми выплатами; `buildLaningSection` вообще не имеет guard на `isBrawlMode`.
- **Explanation**: Билд-анализатор, ClickHouse-клиент и часть коучинга применяют допущения 6v6 Normal к 4v4 раундовому Street Brawl.
- **Impact**: В матчах Street Brawl аналитика возвращает пустые выборки ClickHouse, падает на нерелевантный `popular_items` от Normal, теряет данные раундов 2-5 и выдает искаженные рейтинги и советы по `4.8k`/закупке от 800.
- **Recommendation**: Не передавать `minAverageBadge`/`maxAverageBadge` при `apiGameMode === 'street_brawl'`; в Street Brawl передавать `maxColumn = 4` (все раунды); исключить T5 `9999` из Normal-формул инвестов/бюджета/off-meta; отключить `buildLaningSection`, `buildSpike4800Insight` и 800-soul bridge в `purchase-order.ts` при `isBrawlMode`; снизить вес `economy` в `match-ratings.ts` для Brawl.

---

### [Critical] Парадокс Симпсона (base-rate confounding) в `computeEmpiricalBayesMatchupLift` наказывает реальные контр-предметы
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Математическая корректность
- **File & Location**: `shared/analyzer/matchup-bayes.ts:155-175`, `shared/analyzer/candidate-pool.ts:426-428`
- **Evidence**:
  ```ts
  // shared/analyzer/matchup-bayes.ts:155, 166-168
  const p0 = (baseStat.wins + 10) / (baseStat.matches + 20)
  const shrunkWr = (stat.wins + priorStrengthK * p0) / (stat.matches + priorStrengthK)
  const lift = shrunkWr - p0
  ```
- **Explanation**: `stat.wins / stat.matches` оценивает $P(W \mid H, I, E)$, а `p0` оценивает $P(W \mid H, I)$. Их разность смешивает реальный эффект предмета с базовым матчапом героя:
  $$\text{lift} = \big[P(W \mid H, I, E) - P(W \mid H, E)\big] - \big[P(W \mid H, I) - P(W \mid H)\big] + \underbrace{\big[P(W \mid H, E) - P(W \mid H)\big]}_{\text{смещение базового матчапа}}$$
  Против сильного контр-пика врага ($P(W \mid H, E) = 44\%$ при $P(W \mid H) = 50\%$) лучший контр-предмет с реальным эффектом $+3\%$ ($47\%$ WR, $n=1000$) получает `lift = -2.68%`, проигрывая бесполезному предмету с $n=30$ (`-1.2%`) и отсутствующему предмету (`0%`). Против слабого врага ($56\%$) любой популярный предмет насыщает `+4.5%` и получает ложный тег `"Сильно против [WeakHero]"`. Та же ошибка - в `computeLaneDelta` (`candidate-pool.ts:426-428`).
- **Impact**: Оптимизатор подавляет проверенные контр-предметы именно в самых тяжелых матчапах, где они нужнее всего, и приписывает ложную контр-силу обычным предметам против слабых врагов.
- **Recommendation**: Использовать difference-in-differences оценку: вычитать из $P(W \mid H, I, E)$ базовый винрейт матчапа $P(W \mid H, E)$ из `analytics.heroCountersStats` (или средневзвешенный WR всех предметов героя в этом бакете `enemy_hero`), сравнивая с $P(W \mid H, I) - P(W \mid H)$: $\Delta_{\text{DiD}} = (\hat{p}_{H,I,E} - p_{H,E}) - (p_{H,I} - p_H)$.

---

### [High] Занижение стандартной ошибки (SE) в state-conditioned WPA и потеря `standard_error`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Математическая корректность
- **File & Location**: `shared/analyzer/matchup-bayes.ts:288-293`, `app/services/deadlock/analytics.ts:138-146`
- **Evidence**: `shrunkSe = Math.hypot(alpha * pooled.se, (1 - alpha) * overallSe)` при том, что `pooled` (бакеты `behind`/`ahead`) является подмножеством `overall`. Кроме того, `analytics.ts:138-146` отбрасывает нативный `standard_error` из `ItemWpaStats`.
- **Explanation**: Формула `Math.hypot` предполагает $\operatorname{Cov}(\hat{\theta}_{\text{state}}, \hat{\theta}_{\text{overall}}) = 0$. Так как state-выборка входит в overall-выборку ($\operatorname{Cov} \approx \operatorname{Var}(\hat{\theta}_{\text{overall}}) > 0$), `shrunkSe` оказывается меньше обеих ошибок (при $\alpha=0.5$ и равных SE - в $\sqrt{2}$ раз, на ~29% ниже!), искусственно завышая `effectiveWpaLow` на `+0.4..+0.6 pp`. Кроме того, бакеты `40` и `50` (почти равные игры) доминируют в `behind`/`ahead` при inverse-variance pooling (`matchup-bayes.ts:14-18, 211-235`).
- **Impact**: Предметы со state-WPA получают незаслуженный бонус по `effectiveWpaLow` относительно предметов без state-разбивки, а сигнал камбэка/сноуболла размывается играми 40-60%.
- **Recommendation**: Сохранять нативный `standard_error` в `analytics.ts`; вычислять дисперсию линейной комбинации с учетом ковариации $\operatorname{Var}(\alpha X + (1-\alpha) Y) \approx \alpha^2 \text{SE}_{\text{state}}^2 + (1-\alpha^2)\text{SE}_{\text{overall}}^2$ (или консервативно $\alpha \cdot \text{SE}_{\text{state}} + (1-\alpha)\cdot \text{SE}_{\text{overall}}$); сузить `behind` до `{10, 20, 30}` и `ahead` до `{60, 70, 80}` (либо применять равные веса по бакетам).

---

### [High] Смещение `expectedIndependentWr` в синергии пар вокруг `0.5` и искажение NPMI без `flowData`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Математическая корректность
- **File & Location**: `shared/analyzer/optimizer.ts:823-839, 936-956`, `shared/analyzer/recommend-build.ts:344-347`
- **Evidence**: `const expectedIndependentWr = clamp(ci.wr + cj.wr - 0.5, 0.1, 0.9)`.
- **Explanation**: Для героя с винрейтом 55% два полностью независимых предмета ($w_i = w_j = 0.55$) дают `expectedIndependentWr = 0.60`, то есть `excessWr = -0.05` (все пары получают системный штраф). Для героя с 45% WR все пары получают системный бонус `+0.03`. При отсутствии `flowData` знаменатель `totalMatches = max(baselineItemStats.matches)` занижен относительно реального числа матчей, что смещает `NPMI` вниз. Дополнительно `buildPairBonusLookup` (`optimizer.ts:936-956`) не фильтрует `conflictMask`.
- **Impact**: Синергия пар искажается в зависимости от глобального винрейта героя и доступности `flowData`.
- **Recommendation**: Перейти на log-odds модель независимости относительно базового винрейта героя $p_H$: $\text{expectedWr} = \sigma(\operatorname{logit}(w_i) + \operatorname{logit}(w_j) - \operatorname{logit}(p_H))$, брать `totalMatches` из `heroStats`/`flowData`, и применять `conflictMask` в `buildPairBonusLookup`.

---

### [High] Тройное доминирование популярности, голодание контр-пула, потолок 4 Vitality и рассинхрон угроз с оптимизатором
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C04 Code Quality / Разнообразие советов
- **File & Location**: `shared/analyzer/candidate-pool.ts:50-52, 111-116, 133, 491-497, 605-616, 682-708`, `shared/analyzer/threat-profile.ts:936-965`, `shared/analyzer/recommend-build.ts:459-461`, `shared/analyzer/optimizer.ts:381, 437`
- **Evidence**:
  1. `0.48 * corePrior` (`+0.26..+0.40`) перевешивает максимум `5.0 * wpaSignal` (`±0.20`) и `3.8 * vsDelta` (`±0.17`); дополнительно `viability = clamp(sqrt(pickRate / 0.16), 0.3, 1.0)` урезает теги редких контров на 45-70%; дополнительно `synergy` тянет популярные пары.
  2. `counterRanked.slice(0, 8)` резервирует лишь **8 слотов суммарно на все 8 категорий угроз**, причем после умножения на `viability` - популярная броня вытесняет `anti_heal`, `anti_cc`, `anti_mobility`, `melee_defense`.
  3. `maxVitalitySlots = 4` (`recommend-build.ts:459-461`) жестко запрещает 5-й Vitality-слот, где живет большинство контров.
  4. `threat-profile.ts:936-959` включает `healThreat` от `enemySustainItemCount` + `enemySustainHeroes` + `sustainToDamageRatioPct`, а `candidate-pool.ts:111-116` смотрит только `enemyHealingPerMin > 1600` (обнуляя `anti_heal` в оптимизаторе при активной угрозе в UI!). `computeCcIntensity` (`50-52`) отбрасывает `slow`; `anti_mobility` (`133`) равен `0.0` при 1 расфиженном мобильном керри (`enemyMobilityThreats = 1`).
  5. `1 - exp(-2.4 * mass)` (`optimizer.ts:381`) дает 79% насыщения от одного слабого вторичного тега (`0.65`), блокируя покупку профильного контра.
- **Explanation**: Математические веса и квоты пула системно подавляют ситуативные контр-предметы в пользу универсального шаблонного билда.
- **Impact**: Рекомендации выглядят однообразно от матча к матчу и нередко противоречат вкладке `Угрозы и враги` (вкладка требует антихил/антимобильность, а билд их не берет).
- **Recommendation**: Единый источник вектора угроз (синхронизировать `threat-profile.ts` и `candidate-pool.ts`, учитывать расфиженность одиночного мобильного/хилящего врага); квотировать пул **по каждой активной угрозе отдельно** (минимум 2-3 кандидата на каждую угрозу с `intensity >= 0.35`); ослабить двойной штраф популярности (убрать `viability` для явно профильных контр-предметов при высокой угрозе и снизить вес `corePrior` относительно `wpaSignal` + `counterTerm`); поднять `maxVitalitySlots` до `5-6` при >= 2 высоких защитных угрозах.

---

### [High] Эндогенность исходящего урона, обнуление отрицательных резистов и ошибочная физика Armor Piercing Rounds
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Доменная физика Deadlock
- **File & Location**: `shared/analyzer/threat-profile.ts:233-251, 314-322, 612, 802-816`, `shared/analyzer/item-stats.ts:184, 208, 227, 258-261`, `shared/analyzer/optimizer.ts:276-287, 306-332`
- **Evidence**:
  1. Исходящий урон (`outDmg`, `outByEnemySlot`) берет только post-mitigation `statType === 0` без `statType === 3`. Если враги купили Bullet Armor, пулевой урон игрока падает в 2.5 раза -> `outByEnemySlot` в 2.5 раза занижает вес бронированных врагов в `weightedBulletResistPct` (`threat-profile.ts:612`) и может переключить `dominantType` с `'bullet'` на `'hybrid'`/`'spirit'`.
  2. `item-stats.ts:184, 208, 258-261` зажимает все резисты и HP через `Math.max(0, ...)`, превращая поддержку отрицательных резистов в `optimizer.ts`/`item-stats.ts` в мертвый код (штрафы `Glass Cannon`, `Fury Trance`, Broker curses не влияют на EHP).
  3. `item-stats.ts:227` моделирует `upgrade_aprounds` как плоский шред (`ProcChance * 0.45`), что через `computeAdditiveShredDpsGainPct` дает `+27%` DPS по цели с `0%` резиста (в игре Armor Piercer дает `0%` по `0%` резиста).
  4. `blendedShares` (`0.55 * preMit + 0.45 * lethal`, `threat-profile.ts:802-816`) смешивает pre-mitigation урон с post-mitigation добиваниями и расходится с сырыми суммами урона в UI.
  5. Несогласованные потолки резиста: `95%` (`item-stats.ts:81`), `88%` (`optimizer.ts:276`), `85%` (`item-stats.ts:112`).
- **Explanation**: Физическая модель боя искажает ценность шреда, пробития брони и предметов с минусовыми статами.
- **Impact**: Недооценка Bullet Shred против бронированных фронтлейнеров, переоценка Armor Piercer против тонких целей без брони, слепота к штрафам EHP от `Glass Cannon` и проклятий The Broker.
- **Recommendation**: Суммировать `statType === 0 + 3` для `outDmg` и `outByEnemySlot`; сохранять знаковые (отрицательные) резисты/HP в `item-stats.ts`; ввести отдельное поле `bulletResistIgnorePct` для `upgrade_aprounds` с формулой $\text{gain} = \frac{1 - R(1 - p_{\text{ign}})}{1 - R} - 1$ (равной `0` при $R \le 0$); использовать единый cap резиста (85%) и чистые `preMit` доли для отображения и базового EHP (с отдельным показателем `lethal` при необходимости).

---

### [High] Перекосы калибровки рейтинга `S+..F`: сжатие `utility`, потеря роли Spirit Carry, отсутствие защиты сплит-пушеров и duration-bias в `zHero`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C08 Project Agreements
- **File & Location**: `shared/analyzer/match-ratings.ts:183-229, 515-594, 665-749, 835-850`, `app/services/deadlock/analytics.ts:958-992`
- **Evidence**:
  1. `computeUtilityPillarZ` (`696-749`) смешивает 5 слабо коррелированных метрик (`0.32*cc + 0.22*heal + 0.08*barrier + 0.24*mit + 0.14*antiHeal`), сжимая $\text{SD}(\text{utilityZ}) \approx 0.55\text{--}0.65$ при том, что `computeCompositeScale` предполагает единичную дисперсию каждого столпа. При этом веса одинаковы для хилеров и танков.
  2. `resolvePlayerRoleProfile` (`183-229`) вообще не считает `spiritShare` и не включает `heroType === 'mystic'` в `carry` -> спирит-керри (Seven, Pocket, Grey Talon, Geist) получают роль `balanced` или даже `frontline`, а `brawler` с `weaponShare >= 0.46` перехватывается на строке 216 как `carry`.
  3. `computeCombatPillarZ` (`665-693`) не имеет защиты по KP для сплит-пушеров (в отличие от `coaching-combat.ts:166`) и не применяет `teamDebias` к `dmgZ` (50% Combat) и `preObjZ`.
  4. `zHero` сравнивает per-minute метрики с общим средним (~30 мин): в коротких матчах (`<15м`) все 12 игроков занижаются, в долгих (`>45м`) - завышаются.
  5. `analytics.ts:978` подставляет фиктивное `matches: 30` при `std > 0` (истинно уже при $N \ge 2$), обходя гейт минимальной выборки.
- **Explanation**: Модель нарушает принцип равного масштаба ролей (ADR-0001/ADR-0004) для саппортов, танков, спирит-керри и сплит-пушеров.
- **Impact**: Заниженные оценки у саппортов, спирит-керри и пушеров; перекосы оценок в коротких/затяжных матчах и на новых героях с малой выборкой.
- **Recommendation**: Нормировать внутреннюю дисперсию каждого столпа на его ожидаемое SD; разделить суб-веса `utility` для `support` (`heal/barrier/cc`) vs `frontline` (`mit/cc/antiHeal`); добавить `spiritShare` и `mystic` в `resolvePlayerRoleProfile` и порядок проверки `brawler`; перенести KP-guard для сплит-пушеров и `teamDebias` на `dmgZ`/`preObjZ`; запрашивать `heroBenchmarks` в бакете длительности или использовать `playerPerformanceCurve` на `match.durationS`; не фабриковать `matches = 30` без подтверждения выборки (можно сверять с `gameStats`/`heroStats`).

---

### [High] Ошибки обработки ливеров и AFK: клеймение Safe-to-Leave тиммейтов, загрязнение медиан и `+2σ` Survival у AFK
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C04 Code Quality / C08 Project Agreements
- **File & Location**: `shared/analyzer/match-ratings.ts:953-977, 1165-1289, 1389-1491`, `shared/analyzer/coaching.ts:242-267`
- **Evidence**:
  - `isPrimary = t <= earliestAbandonS + 60` (`match-ratings.ts:965`, `SAFE_TO_LEAVE_GRACE_S = 60`).
  - Ливеры остаются внутри `allRows`, `rowsByTeam`, `teamMedians` и `computeLobbyUnspentMedians`.
  - `left_safe` игроки делятся на полный `match.durationS` и не исключаются из `assignMvpAndSvp`.
  - AFK-игрок на базе без смертей получает `deadTimeSharePct = 0`, `lateDeaths = 0`, `goldDeathLoss = 0` -> `survivalZ ≈ +1.5..+2.0`.
- **Explanation**: После того как первый игрок ливнул и матч стал "Safe to Leave", тиммейты, вышедшие в первые 60 секунд, ошибочно получают статус `'leaver'` + `'ruiner'` и потолок оценки `32 (D)`. Присутствие ливеров в массивах лобби и команды смещает `teamMedian` вниз, маскируя реальные просадки или раздавая незаслуженный `SVP`.
- **Impact**: Несправедливые бейджи `"Ливнул"` на невиновных игроках, искажение оценок остальных 10-11 участников и "выживание" AFK-игроков выше порога `"Низкий импакт"`.
- **Recommendation**: Считать первичным ливером только игрока с минимальным `abandonMatchTimeS` (окно `<= 5s` на одновременный дисконнект), остальных помечать `left_safe`; исключать ливеров из `lobbyValues`, `teamValues`, `teamMedians`, `computeLobbyUnspentMedians` и `assignMvpAndSvp`; делить per-min метрики `left_safe` на их фактическое время в игре (или помечать `N/A`); добавить детектор AFK (околонулевой урон + замерший NW), обнуляющий бонус `survivalZ`.

---

### [High] Парадокс взаимного свапа линий (`detectEffectiveLane`) и запросы по старым линиям в `orchestrator.ts` / `threat-profile.ts`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C04 Code Quality
- **File & Location**: `shared/analyzer/coaching-laning.ts:117-159, 413-426`, `shared/analyzer/threat-profile.ts:1007-1010`, `app/services/deadlock/orchestrator.ts:251-262`
- **Evidence**: `detectEffectiveLane` суммирует ранний урон по статическому `enemy.assignedLane`; `threat-profile.ts:1007-1010` и `orchestrator.ts:251-262` вообще используют сырой `assignedLane`.
- **Explanation**: Если вражеская команда 1 свапнула линии `1 <-> 6`, а команда 0 осталась на своих местах, игроки команды 0 на линии 1 дерутся с врагами, у которых `assignedLane === 6`. `detectEffectiveLane` ошибочно переносит стоявших на месте игроков команды 0 на линию 6 (а свапнувшихся врагов - на линию 1), ломая и пары оппонентов, и привязку к Guardian (`resolveGuardianOutcome`). Кроме того, `ThreatProfile.vue` показывает до-сваповых врагов, противореча `CoachingOverview.vue`, а `orchestrator.ts` запрашивает `laneItemStats` против неверной пары врагов.
- **Impact**: Неверный вердикт лайнинга (победа/поражение линии и судьба Guardian), противоречие между вкладками и ложные lane-item рекомендации в каждом матче со свапом.
- **Recommendation**: Определять фактическую линию каждого игрока по ранним координатам `matchPaths` (`0..480s`, ближайший Guardian/коридор линии) с фолбэком на граф парного урона (2-компонентный матчинг команд, где сдвинувшаяся сторона определяется по дистанции к своему Guardian), и передавать эффективных оппонентов в `threat-profile.ts` и `orchestrator.ts`.

---

### [High] Несопоставимость `HeroHitRate` и `accuracy`, плюс односторонний бенчмарк ранга в Коучинге
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / Математическая корректность
- **File & Location**: `shared/analyzer/match-normalizer.ts:677-692`, `app/services/deadlock/analytics.ts:328, 436-565`, `shared/analyzer/coaching-combat.ts:131-132, 272-277`
- **Evidence**:
  1. `match-normalizer.ts:690` берет `custom_user_stats['Bullet Stats##HeroHitRate']` (попадания только по героям, ~25-40%), а `coaching-combat.ts:272` сравнивает его с `playerStatsMetrics.accuracy` (попадания по всем целям включая крипов и сферы, ~50-65%), без порога минимальных выстрелов и даже для спирит/мили-билдов.
  2. `analytics.ts:436-565` передает в `playerPerformanceCurve`, `buffStats` и `playerStatsMetrics` только `minAverageBadge: tierBadge` **без `maxAverageBadge`** (в отличие от `fetchHeroRoleBenchmarks`, где задан коридор `[tierBadge - 10, tierBadge + 15]`).
- **Explanation**: Игрокам с нормальным аимом (35% по героям) коучинг системно рисует нижний процентиль точности и снимает `-5..-8` баллов в `Бой`. Одновременно игроки низких и средних рангов (Initiate-Ritualist) сравниваются со всей верхней половиной ладдера вплоть до Eternus под подписью `"к среднему на ранге"`.
- **Impact**: Несправедливые и демотивирующие штрафы по точности и темпу фарма у большинства игроков ниже Phantom/Ascendant.
- **Recommendation**: Для `accuracy` использовать `shotsHit / (shotsHit + shotsMissed)` (сопоставимо с ClickHouse `accuracy`), а `HeroHitRate` сравнивать только с `hero_accuracy` при `totalShots >= 150` и gun/hybrid-профиле; задать верхнюю границу `maxAverageBadge` (`tierBadge + 15`) для всех коучинг-бенчмарков в `fetchHeroCoreAnalytics`.

---

### [High] Ошибки экстраполяции кривой экономики (`scaleEndBenchToDuration`) и поломка `resolveRecommendedUnlockOrder`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Математическая корректность
- **File & Location**: `shared/analyzer/coaching.ts:80-125, 192-211, 487-494, 577-604, 816-824`
- **Evidence**:
  1. `scaleEndBenchToDuration` (`80-125`) ограничивает множитель `factor = clamp(matchDurationS / endBench.gameTimeS, 0.5, 1.6)`, умножает на него `netWorthAvg`, но подставляет в знаменатель несжатый `gameTimeS: matchDurationS`. В 60-минутном матче при конце кривой на 30-й минуте числитель растет в `1.6x`, а знаменатель в `2.0x` -> `benchSoulsPerMin` искусственно занижается на **20%**.
  2. `buildEconomyCurve` (`192-211`) клэмпит `t=0` к первому тику кривой (`180s`, ~2 000 душ -> фейковое отставание `-2 000` на 1-й минуте) и не масштабирует хвост после конца кривой (фейковое опережение `+12k` в лейт-матчах).
  3. `resolveRecommendedUnlockOrder` (`586`) требует `node.abilities.length === 4 && new Set(node.abilities).size === 4`. Так как `abilityOrderTree` содержит все траты AP (включая T1-апгрейд до ультимейта на 3k душ), почти все реальные мета-ордеры имеют префикс `[A, B, A, C]` (`Set.size === 3`) и **отбрасываются**.
  4. `computeAbilitiesScore` (`816-824`) имеет скачок на 4 балла при `wrGap = 0.5%` и дает `+4` балла при `wrGap = 2.0%` (где `advice.ts:808` уже бьет тревогу), а отсутствие любого замаксенного T3 за 30-минутный матч вообще не штрафуется.
- **Explanation**: Экономические бенчмарки систематически врут на старте и в долгих матчах, а мета-порядок открытия скиллов отфильтровывает реальную мету.
- **Impact**: Искаженный график экономики (ложная просадка на 1-й минуте и завышенный отрыв в лейте) и нерабочий аудит порядка открытия способностей.
- **Recommendation**: В `scaleEndBenchToDuration` ставить `gameTimeS: endBench.gameTimeS * factor`; не сравнивать `t < firstCurveTick` (выводить `benchNw: null`) и экстраполировать/обрезать хвост корректно; в `resolveRecommendedUnlockOrder` извлекать порядок **первого появления** 4 уникальных способностей из префиксов длиной 4..8 узлов `abilityOrderTree`; сгладить `computeAbilitiesScore` и добавить проверку на отсутствие замаксенного T3 к 20+ минуте.

---

### [High] Ложные переломные моменты на последней минуте и смещение `turningPoint` к добиванию трона
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C09 UI-UX
- **File & Location**: `shared/analyzer/match-overview.ts:44-104, 183-322, 682-927`, `shared/analyzer/match-interactions.ts:242-302`
- **Evidence**:
  1. `samplePlayerNetWorthAtTime` (`match-overview.ts:44-72`) держит последний снапшот активного игрока плоским до `durationS - 2`, а на `durationS - 1` скачком подставляет `finalNetWorth` (+4k..+6k на игрока = фейковый командный свинг `+20k..+36k` за 1 секунду!).
  2. `findBestSwingWindow` (`183-204`) максимизирует абсолютный `swingSouls` без нормализации на общий NW матча и без учета того, что игра уже была решена (`+20k` перевеса при штурме Патрона).
  3. `buildMatchTimeline` (`82-104`) создает дублирующую точку `minute: N` при `durationS % 60` в `[15, 29]`.
  4. `rootCauses` (`682-927`): пороги `deadGapS >= 120`, `ccGap >= 20`, `healGap >= 10000` не нормированы на длительность; `turning-point` получает `impactScore = swingSouls / 110` (`120-200`), вытесняя структурные причины; `economy-leak` может выдавать тавтологию `"Утечка экономики: киллы и ассисты"`.
- **Explanation**: Алгоритм переломного момента реагирует на артефакт интерполяции и поздний штурм базы вместо реального перелома в мидгейме.
- **Impact**: В большинстве матчей блок `"Переломный момент"` указывает на финальный пуш Патрона, когда исход уже предрешен, снижая доверие к обзору матча.
- **Recommendation**: Для активных (не-ливеров) игроков линейно интерполировать от последнего снапшота до `finalNetWorth` на `durationS` (carry-forward оставить только для ливеров); дедуплицировать последнюю минуту таймлайна; оценивать `turningPoint` по **взвешенному по интриге (leverage) изменению доли NW**: $\Delta \left(\frac{\text{NW}_0 - \text{NW}_1}{\text{NW}_0 + \text{NW}_1}\right) \cdot \text{leverage}(t)$ с затуханием при уже накопленном разрыве `> 20%`; нормировать пороги `rootCauses` на длительность и исключить `killsAndAssists` из макро-утечки экономики.

---

### [High] Дефекты нормализации метаданных и двойная стоимость ClickHouse за мертвые поля
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C06 Algorithmic Complexity / C08 Project Agreements
- **File & Location**: `shared/analyzer/match-normalizer.ts:482-505, 550-585`, `shared/analyzer/threat-profile.ts:289-307`, `app/services/deadlock/analytics.ts:560, 330-341`
- **Evidence**:
  1. `normalizePlayerItemsAndAbilities` (`match-normalizer.ts:482-505`) после `if (isAbilityRow) abilityOrder.push(...)` не делает `continue`, записывая строки способностей в `player.items[]`; проверка `isUpgraded` использует `flags === 1` вместо битовой маски `(flags & 1) !== 0`.
  2. `threat-profile.ts:299-307`: `statType === 4` (Lethal damage) не проверяет `SUMMARY_BUCKETS` и `IGNORED_SPECIFIC_SOURCES`, создавая риск двойного подсчета `inLethal` и мусора в `topSources`.
  3. `normalizePlayerStatSnapshots` (`match-normalizer.ts:550-585`) читает только `gold_sources` IDs `1..12`, теряя все итемные/новогодние/абилковые источники золота (IDs `>= 13`), `goldTeamBonus` и `comebackGold`.
  4. `analytics.ts:560` передает `includeBuffMetrics: isNormal` на `playerStatsMetrics` (OpenAPI прямо предупреждает: **примерно удваивает стоимость ClickHouse-запроса**), но оба распарсенных поля (`permanentBuffsPerMin`, `firstPermanentBuffTimeS`) **нигде не используются**.
- **Explanation**: Утечка сырых данных из метаданных + напрасная трата квоты ClickHouse пользователя.
- **Impact**: Ошибки подсчета предметов/смертельного урона, неполный баланс источников душ (особенно в новогодних матчах и с `Trophy Collector`/`Cultist Sacrifice`), и повышенный риск `429`/`503` из-за 2x-цены неиспользуемых буфф-метрик.
- **Recommendation**: Добавить `continue` для `isAbilityRow` (проверяя принадлежность к `catalog.abilities` / не-upgrade); заменить `flags === 1` на `(flags & 1) !== 0`; добавить `SUMMARY_BUCKETS`/`IGNORED_SPECIFIC_SOURCES` в `statType === 4`; поддержать агрегирование `gold_sources >= 13` в категорию `"Предметы и способности"`; либо перевести `coaching.ts` на `permanentBuffsPerMin`, либо убрать `includeBuffMetrics: true`.

---

### [High] Две конфликтующие 6-осевые шкалы на одном экране и потеря уже вычисленной персонализации в UI
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C09 UI-UX
- **File & Location**: `app/widgets/match/MatchHeroDossier.vue:53-59, 187-207`, `app/widgets/coaching/CoachingOverview.vue:16-74, 207-225`, `app/widgets/coaching/CoachingActionList.vue:16-50`, `shared/analyzer/advice.ts:494-498, 627-629, 980-1030`
- **Evidence**:
  - Левая панель `MatchHeroDossier.vue` показывает `Оценка матча: X / 99` (центр `56`, зеленый `>= 70`) с 6 осями (`Бой`, `Экономика`, `Линия`, `Объекты`, `Выживаемость`, `Утилити`).
  - Сразу справа `CoachingOverview.vue` показывает `Общая: Y / 100` (центр `68-74`, зеленый `>= 75`) с другими 6 осями (`Линия`, `Экономика`, `Бой`, `Способности`, `Позиция`, `Билд`). Средний игрок видит рядом `56/99` (желтый) и `72/100` за одну и ту же `Экономику` / `Линию` / `Бой`.
  - В `CoachingActionList.vue:16-50` вообще не рендерятся уже рассчитанные `habitContext` (`"Системно (N игр)"` / `"Разовый сбой"`, ради которого делается отдельный запрос `fetchPlayerHeroBaseline`!), `impactLabel`, `iconKey` и `dimension`.
- **Explanation**: Пользователь видит противоречивые числа за одинаковые оси и не получает самый ценный персональный инсайт (системная ли это привычка игрока или разовый сбой в этом матче).
- **Impact**: Подрыв доверия к оценкам, визуальный шум и потраченный впустую запрос `playerHeroStats`.
- **Recommendation**: Развести роли панелей: оставить в левой панели итоговый грейд матча (`S+..F`, `score/99`, роль, KDA, эффективность билда) без дублирующих 6 баров, либо убрать полосу из 7 карточек вверху `CoachingOverview` и показывать оценку каждого раздела коучинга прямо в заголовке его блока; вывести `habitContext` и `impactLabel` компактными бейджами на карточках Top-3 в `CoachingActionList.vue`.

---

### [Medium] Ловушки оптимизатора (`BEAM_WIDTH = 6`, step-0 T4-перекос, 1-Opt) и искажение LOO / `computeBuildEfficiency`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C06 Algorithmic Complexity
- **File & Location**: `shared/analyzer/optimizer.ts:18-19, 369-371, 412, 530-807, 864, 1066-1081`, `shared/analyzer/build-evaluator.ts:71, 130, 242-368`
- **Evidence**:
  1. На `step = 0` (`k = 1`) `scoreState` применяет полные штрафы `underSpend`, `shareDev` и dead-zone `3200..4799` (`-0.16` против `+0.30` на 4.8k = `0.46` искусственного перекоса в пользу дорогих T4 при `BEAM_WIDTH = 6`).
  2. Локальный поиск (`15` итераций) проверяет только одиночные 1-for-1 замены и не способен найти парные бюджетные улучшения `{T4 6400, T1 800} <-> {T3 3200, T3 3200}` или парный заход в 4.8k спайк `{T3 3200 + T2 1600}`.
  3. LOO `marginalImpact = fullScore - withoutScore - 0.25` (`optimizer.ts:1066-1081`) сравнивает предмет с **пустым слотом** (триггеря `-1.0 * underSpend` при удалении дорогого T4), завышая статус `'keep'` для посредственных T4.
  4. `computeBuildEfficiency` (`build-evaluator.ts:328-368`) сжимает плохие 12-слотовые билды к ~45% (`floorScore = 0`), не включает `ehpRatio` в `composite`, и при `recScore < 0` + пустом `actualOwnedIds` возвращает `100%` (`evaluateCandidateSubset` возвращает `0` при `k = 0`).
- **Explanation**: Оптимизатор застревает в локальных минимумах вокруг T4, а оценка реального билда смещена в пользу дорогих предметов.
- **Impact**: Упущенные оптимальные комбинации 2xT3 + 4.8k спайк и завышенные оценки слабых T4-слотов игрока.
- **Recommendation**: Отключать `underSpend` и dead-zone до последних 2-3 шагов бим-поиска (или увеличить `BEAM_WIDTH` до `10-12` + добавить ограниченный 2-Opt swap по парам слотов `T4+T1 <-> T3+T3` и 4.8k-комбинациям); вычислять LOO как разницу с лучшей заменой того же бюджета (а не пустым слотом); исправить `evaluateCandidateSubset(k=0)` и нормализовать `floorScore` относительно среднего случайного/базового билда того же числа слотов.

---

### [Medium] Доменные дефекты порядка закупки (`purchase-order.ts`)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Доменная физика Deadlock
- **File & Location**: `shared/analyzer/purchase-order.ts:154-216, 390-416, 468-528`
- **Evidence**:
  1. Не учитывается возврат 50% стоимости временных T1-предметов при продаже в `cumulativeSouls` (`line 510`, завышение на +400 душ за каждый temp-слот).
  2. Не соблюдается прогрессия Flex-слотов `9 -> 10 -> 11 -> 12` (с первого шага используется финальный `targetSlots`, а `walkerUnlockTimesByTeam` отброшен в `match.ts:244`) и не проверяется лимит 4 активных предметов при добавлении временных активок.
  3. Жесткая сортировка ставит ВСЕ T1 впереди ВСЕХ T2 (`lines 397-400`), отодвигая срочные лайновые T2-контры (`Healbane`, `Reactive Barrier`, `Battle Vest`).
  4. Баг общих компонентов: если два рекомендованных апгрейда делят один T1-компонент (например, `Sprint Boots` -> `Enduring Speed` + `Majestic Leap`), `registerComponentDrafts` (`198`) вставляет T1 только один раз; после первого апгрейда второй отображает `"Апгрейд из [T1]"` без купленного компонента.
  5. `edgeWeight` (`154-159`) не нормирован на число матчей и упирается в потолок `3000` на популярных героях.
- **Explanation**: Порядок закупки нарушает реальные ограничения магазина, слотов и экономики Deadlock.
- **Impact**: Игрок получает невыполнимый в ранней игре (до сноса Walkers) план слотов или завышенную смету душ.
- **Recommendation**: Учитывать 50% refund при `sell` временных предметов; трекать текущие занятые слоты против `9 + unlockedWalkers(t)` и лимит 4 активок; разрешить срочным T2-контрам с высокой `laneUrgency` вставать после первых 2-3 базовых T1; учитывать кратность общего T1-компонента; нормировать `edgeWeight` по `matches`.

---

### [Medium] Хрупкость единиц Vitality-инвестов (`%` vs плоское HP) и устаревшие fallback-кривые
- **Finding Type**: Assumption (подтвержденный дефект fallback-таблицы + допущение по единицам живого API)
- **Confidence**: Medium
- **Category**: C03 Regression / Доменная физика Deadlock
- **File & Location**: `shared/analyzer/investments.ts:19-63, 119-121`, `shared/analyzer/optimizer.ts:277`, `shared/analyzer/build-evaluator.ts:52`
- **Evidence**: `DEFAULT_HERO_COST_BONUSES` (`investments.ts:19-63`) содержит устаревшие пороги `6400/8000/11200` (вместо актуальных `7200/9600` и бонусов `+49% / +135%` Weapon). `investments.ts:119` жестко задает `bonusUnit: '%'` для `vitality`, а `optimizer.ts:277` и `build-evaluator.ts:52` используют `1 + vitalityBonusPct / 100`.
- **Explanation**: По актуальной вики Deadlock (Shop Rework) бонус Vitality на 4 800 душ равен `+525` плоского HP (на 28 800 - `+1 400` HP), а не `%`. **Требует проверки**: проверить в живом ответе `https://assets.deadlock-api.com/v2/heroes` формат `hero.cost_bonuses.vitality[].bonus` (возвращает ли текущий билд Valve проценты `~38..66` или плоское HP `~525..1400`). Если живой API возвращает плоское HP, формула `baseMaxHealth * (1 + 525/100)` увеличивает EHP в **6.25 раза** и обрушивает `calibrateBaseMaxHealth` до пола `400 HP`!
- **Impact**: Критическое искажение EHP и отображения бонуса Vitality при переключении Valve на плоское HP (либо при срабатывании устаревшего fallback).
- **Recommendation**: Обновить `DEFAULT_HERO_COST_BONUSES` до актуальных порогов; добавить явное определение единицы (или адаптивный guard: если `max(vitalityCurve.bonus) > 120`, трактовать как плоское `+HP` с `bonusUnit: ' HP'`, а не `%` множитель).

---

### [Medium] Дефекты `computeItemChurn`: ретроактивное прощение, 100% shop-undo и жесткий `activeCount >= 11`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Доменная физика Deadlock
- **File & Location**: `shared/analyzer/coaching.ts:390-436`
- **Evidence**:
  - `other.isCorrupted` проверяется без проверки близости по времени (`line 416`): продажа предмета X на 12:00, повторная покупка на 25:00 и порча на 26:00 ретроактивно списывают реальную продажу на 12:00.
  - `activeCount >= 11` (`line 421`) игнорирует фактические `match.unlockedSlotsByTeam`: при 0 снесенных Walkers игрок упирается в потолок на **9/9 слотах** и получает ложный штраф churn за замену T1.
  - Не учитывается окно 100% возврата при отмене покупки в магазине (продажа в первые ~10-15с без выхода из магазина).
- **Explanation**: Формула потерь на перепродаже не отражает реальные правила магазина и Flex-слотов Deadlock.
- **Impact**: Ложные штрафы в рейтинге (`economy`) и ложные советы `action-item-churn`.
- **Recommendation**: Требовать `Math.abs(other.gameTimeS - entry.soldTimeS) <= 5` для `isCorrupted`; сравнивать `activeCount` с `unlockedSlotsByTeam[team]` (порог `>= unlockedSlots - 1`); прощать мгновенный shop-undo (`soldTimeS - gameTimeS <= 10`).

---

### [Medium] Ложные штрафы за смерть в пите Mid-Boss и игнорирование кражи Rejuvenator
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Доменная физика Deadlock
- **File & Location**: `shared/analyzer/coaching.ts:981-996`, `shared/analyzer/match-ratings.ts:238-250`, `shared/analyzer/advice.ts:887-898`
- **Evidence**: `overlapsEnemyMidBossKill` штрафует любую смерть за `<= 70s` до убийства Mid-Boss врагами (`rankScore = 94`, высший приоритет!), не проверяя ни координаты смерти (контест в пите), ни `mb.teamClaimed` (кто реально забрал Rejuvenator).
- **Explanation**: Игрок, который пожертвовал собой в пите Mid-Boss ради кражи кристалла (и даже успешно помог команде его украсть!), получает самый суровый анти-коучинговый совет `"оставил команду 5v6 перед Mid-Boss"`. Обратная ситуация (умер при своем Mid-Boss -> враг украл Rejuvenator) игнорируется, а кража Rejuvenator не дает кредита в `match-ratings.ts`.
- **Impact**: Несправедливый топ-1 негативный совет за правильный командный контест.
- **Recommendation**: Различать смерть до начала контеста (`delta > 15s` или вне зоны пита) от смерти в самом пите; проверять `mb.teamClaimed !== playerTeam`; добавлять положительный фактор в `match-ratings.ts` за успешный Rejuvenator steal / secure.

---

### [Medium] Шаблонность советов, потеря второго `4.8k` спайка, рассинхрон `42% vs 50%` и дублирование между вкладками
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C09 UI-UX / Качество советов
- **File & Location**: `shared/analyzer/advice.ts:110-133, 241-267, 528-536, 690-700, 891-938, 996-1030`, `shared/analyzer/item-reasons.ts:12-29, 44-47, 129-147`, `shared/analyzer/build-evaluator.ts:74-130`, `app/pages/match/[id]/index.vue:301, 656-665`
- **Evidence**:
  1. `buildSpike4800Insight` (`advice.ts:110-133`) делает `return` на первом слоте, теряя второй пропущенный `4.8k` спайк.
  2. `threat-profile.ts:965` ставит `medium` угрозу с `42%`, а `buildIncomingDefenseInsight` (`advice.ts:243`) срабатывает лишь с `50%` -> зона `42-49%` показывает угрозу без совета.
  3. `item-reasons.ts:44-47, 129` скрывает контр-причину у популярных контров (`pickRate >= 0.45 && maxCounterDrive < 0.65`), подставляя шаблон `"Кор-слот (50% пик)"`, который дублирует футер карточки.
  4. `action-deaths` советует `"не затягивать пуш глубоких линий"` даже при `deathsOnEnemyHalf === 0`; `action-burst-deaths` и `action-midboss-death` не называют киллеров/способности/тайминги; `action-item-churn` не называет проданные предметы; `build-evaluator.ts` пишет `"Стоило догрейдить"` без имени целевого апгрейда; все перенесенные в Top-3 билд-инсайты получают одинаковый текст `"заранее заложить в мидгейм-слот"`.
  5. Дедупликация между `CoachingActionList` и `ThreatInsights`, заявленная в комментарии `advice.ts:1068`, не реализована; бейдж вкладки `Угрозы и враги` (`index.vue:301`) включает хвалебные `severity: 'low'` карточки.
- **Explanation**: Часть советов пересказывает сухую статистику вместо предметной причины из уже собранных данных матча, а одни и те же карточки повторяются на соседних вкладках.
- **Impact**: Ощущение "шаблонности" советов и потеря ценности при регулярном использовании.
- **Recommendation**: Вернуть все пропущенные `4.8k` спайки; выровнять порог на `42%`; сохранять контр-причины при `maxCounterDrive >= 0.45`; параметризовать `action-deaths`, `action-burst-deaths`, `action-midboss-death`, `action-laning`, `action-item-churn` и `build-evaluator.ts` реальными сущностями из матча (имя киллера, способность из `topSources`, тайминг, проданный предмет, целевой апгрейд, враги на линии); фильтровать/помечать продублированные инсайты в `ThreatInsights` и считать бейдж вкладки только по `severity !== 'low'`.

---

### [Medium] Высокая когнитивная нагрузка и многократное повторение данных на `/match/[id]`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C09 UI-UX
- **File & Location**: `app/widgets/coaching/CoachingOverview.vue`, `app/widgets/build/BuildComparison.vue:137-284`, `app/widgets/build/BuildItemCard.vue:151-216`, `app/widgets/threats/ThreatProfile.vue:105-219, 320-328`, `app/widgets/match/MatchVerdictPanel.vue:460-480`
- **Evidence**:
  - На экране по умолчанию (`Left Rail + Коучинг`) одновременно ~80 видимых чисел, 19 шкал, 15-21 бейдж и 35+ мини-карточек без сворачивания здоровых разделов.
  - На вкладке `Билд и закупка` - до **28 `BuildItemCard` и 28 поповеров** (причем 4 карточки `Топ пропущенных предметов` полностью дублируются внутри `Рекомендуемый`).
  - Внутри самой `BuildItemCard` `:note` дублирует `% пик` / `WPA` / `WR` из футера.
  - `ThreatProfile.vue:323` содержит ложный текст подсказки `"и шреда врагов"` (EHP шред не учитывает) и показывает другое значение EHP, чем `MatchHeroDossier.vue:228`.
  - Сводка 3 линий `0-9м` повторяется дважды на Обзоре матча (`MatchVerdictPanel` и `MatchTimelineChart`).
- **Explanation**: Инструмент показывает пользователю все диагностические срезы сразу на одном уровне визуального веса, вместо ведения от "3 главных действий" к деталям по запросу.
- **Impact**: Когнитивная перегрузка при первом открытии разбора; ключевые советы тонут в десятках второстепенных цифр.
- **Recommendation**: См. раздел 5.3 (Progressive Disclosure, единый Scorecard, снятие дублей 4 пропущенных карточек и чистая семантика `BuildItemCard`).

---

### [Low] Разрывность `computeRobustZ` при `MAD -> 0` и нестабильность `zTeam` при `N = 4..6`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / Математическая корректность
- **File & Location**: `shared/utils/math.ts:39-57`, `shared/analyzer/match-ratings.ts:535-545`
- **Evidence**: Переключение с `1.4826 * MAD` на `1.2533 * MeanAD` происходит скачком при `scale <= 1e-9` (на разреженных метриках вроде `teammateHealPerMin` изменение одного игрока с `0.5` на `0` меняет знаменатель z-score в 4 раза). При `N = 4` (Street Brawl) и `N = 6` асимптотический `1.4826 * MAD` смещен вниз.
- **Explanation**: Жесткий порог `1e-9` создает чувствительность к шуму, а маловыборочный MAD занижает масштаб.
- **Recommendation**: Использовать гладкий `scale = Math.max(1.4826 * mad, 0.85 * 1.2533 * meanAd, minScale)` (либо `Q_n` / trimmed SD), а `teamDebias` отключать при `teamValues.length < 5` и нормировать дисперсию бленда `0.55 * zLobby + 0.45 * zTeam`.

---

### [Low] Квантизация даты патча вниз (`floor`), приоритет 1 игрока в `resolveMatchAverageBadge` и бессрочный `playerHeroStats`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C08 Project Agreements
- **File & Location**: `shared/analyzer/match-normalizer.ts:178-198`, `app/services/deadlock/match.ts:175-189`, `app/services/deadlock/analytics.ts:757-766, 835-854`
- **Evidence**:
  - `Math.floor(latestBigPatchTs / 86_400) * 86_400` захватывает до 23.9 часов допатчевых матчей.
  - `resolveMatchAverageBadge` ставит `playerMedianBadge` выше `matchAverageBadge` даже при 1 откалиброванном игроке.
  - `fetchPlayerHeroBaseline` не передает `minUnixTimestamp`, смешивая матчи прошлых лет/4-лайновой карты.
  - Условие расширения окна `flow < 150 && baseline.length < 12` блокирует расширение для редких героев в Eternus, а пустой результат `fetchScopedEnemyItemStats` не кэшируется.
- **Explanation**: Мелкие перекосы границ выборки загрязняют статистику после свежих патчей и в смешанных лобби.
- **Recommendation**: Использовать `Math.ceil` для UTC-границы патча (при `now - latestBigPatchTs >= 86_400`); предпочитать `matchAverageBadge` (брать `playerMedianBadge` только при `>= 6` игроках); ограничить `fetchPlayerHeroBaseline` последними 60-90 днями; кэшировать пустые ответы `fetchScopedEnemyItemStats` на короткий TTL (5 мин).

---

### [Low] Локальные технические и текстовые расхождения
- **Finding Type**: Improvement Suggestion
- **Confidence**: High
- **Category**: C04 Code Quality / C09 UI-UX
- **File & Location**: `shared/analyzer/match-normalizer.ts:30`, `shared/analyzer/match-interactions.ts:34-101`, `shared/analyzer/off-meta.ts:12`, `shared/analyzer/coaching.ts:1079-1080`, `shared/analyzer/item-reasons.ts:109`, `app/widgets/build/BuildItemCard.vue:175`, `app/pages/match/[id]/index.vue:397`
- **Evidence**:
  - `stat_type === 7` (`mitigated_by_source`) хранится в памяти без единого потребителя.
  - В `match-interactions.ts` отбрасывается `titan` (Патрон фаза 1), `shrine` привязываются по порядку, а не по стороне, а проекция миникарты (радиальный clamp `0.455`) не совпадает с прямоугольным clamp `[0.04, 0.96]` в `coaching.ts`.
  - `MELEE_OFFENSE_ITEM_PATTERN` в `off-meta.ts:12` содержит устаревшие className (`melee_lifesteal`, `spirit_strike`) и пропускает `upgrade_acolytes_glove`, `upgrade_boxing_glove`, `upgrade_runed_gauntlets`.
  - Несогласованность единиц и тона: `pp WPA` vs `% WPA`, смешение `"Вы"` и `"ты"`, неочевидные аббревиатуры (`0Л/2М/3Лт`, `B/S/M`, `Max Falloff (Gun)`, `TTK`, `Imbue`).
- **Explanation**: Накопленный технический и текстовый долг снижает опрятность интерфейса и точность миникарты.
- **Recommendation**: Удалить или задействовать `stat_type === 7`; унифицировать проекцию миникарты; обновить `MELEE_OFFENSE_ITEM_PATTERN`; привести копирайт к единому тону `"ты"` и расшифровать/объяснить жаргон (`WPA`, `TTK`, фазы).

---

## 5. Качественные подходы к аналитике (точность, разнообразие и низкая когнитивная нагрузка)

### 5.1 Причинно-следственная математика вместо сырого Win Rate

1. **Иерархия сигналов без survivorship bias**:
   - **Уровень 1 (базовая ценность предмета)**: `itemWpaStats` (`wpa` + нативный `standard_error` -> `wpaLow` с учетом ковариации в state-бленде) как главный несмещенный сигнал, дополненный `itemFlowStats.adjusted_win_rate` и `itemFlowStats.leave_one_out`.
   - **Уровень 2 (контр-эффект против конкретных врагов)**: Difference-in-Differences вместо вычитания `p0`:
     $$\Delta_{\text{DiD}}(H, I, E) = \big(\hat{p}(W \mid H, I, E) - \hat{p}(W \mid H, E)\big) - \big(\hat{p}(W \mid H, I) - \hat{p}(W \mid H)\big)$$
     где $\hat{p}(W \mid H, E)$ берется из одного батчевого кэшируемого запроса `heroCountersStats` (по рангу и патчу). Это гарантирует, что контр-предметы против тяжелых матчапов получают заслуженный положительный лифт.
   - **Уровень 3 (синергия пар в лог-шансах)**:
     $$\text{excessLogOdds}(i, j) = \operatorname{logit}(w_{ij}) - \big(\operatorname{logit}(w_i) + \operatorname{logit}(w_j) - \operatorname{logit}(p_H)\big)$$
     Полностью устраняет смещение от базового винрейта героя (45% vs 55%).
2. **Физика боя и ролей Deadlock**:
   - Считать исходящий урон и веса врагов по **pre-mitigation** (`statType 0 + 3`), чтобы покупка брони врагами усиливала, а не ослабляла рекомендацию шреда.
   - Поддерживать **отрицательные статы** в EHP (`Glass Cannon`, `Fury Trance`, Broker penalties) и отдельную формулу **игнорирования положительного резиста** для `Armor Piercing Rounds`.
   - В рейтинге `S+..F`: развести суб-веса `utility` по ролям (`support` / `frontline` / `carry`), добавить `spiritShare` + `mystic` в `carry`, добавить `split-pusher KP guard` и нормировать дисперсию каждого столпа.
3. **Двухфазный поиск билда с гарантией контров**:
   - Квотировать `searchPool` **по каждой активной угрозе** (минимум 2-3 контр-кандидата на угрозу с `intensity >= 0.35`) до отбора по популярности.
   - Добавить в `optimizer.ts` ограниченный **2-Opt обмен** (1-2 пары: `{T4, T1} <-> {T3, T3}` и парный вход в `4.8k` спайк `{T3 + T2}`) и не применять `underSpend` на ранних шагах бим-поиска.
   - Ввести явный слой **Event / Broker / Corrupted items**: отдельный компактный блок `"Подарки The Broker / Порченые предметы"` с учетом их реальных статов в EHP, но без загрязнения 9-12 слотового бюджета и инвестов.

### 5.2 Углубление и разнообразие советов (полный охват механик Deadlock)

Чтобы советы перестали быть однотипными и стали похожи на разбор от тренера ранга Eternus, стоит опереться на **уже имеющиеся в метаданных и API сигналы**:

1. **Привязка к конкретным виновникам, таймингам и предметам (0 новых API-запросов)**:
   - *Смерти*: вместо `"снизить число смертей"` -> *"3 из 5 смертей - в мидгейме (11-18 мин) на вражеской половине от Lash (Death Slam) и Pocket (Affliction); 2 из них - берст за <2.5с без Spirit Shielding/Debuff Remover"*.
   - *Лайнинг*: вместо шаблонного *"купи T1 на защиту"* -> связывать с реальной парой врагов на линии (`detectEffectiveLane`) и профилем урона `0-9м` (против спирит-поука - `Extra Regen` / `Spirit Shielding`, против мили-давления - `Rebuttal` / `Extra Stamina`, против потери сфер - совет по confirm/deny + Heavy Melee по крипам).
   - *Перепродажи*: называть 1-2 самых дорогих проданных предмета без апгрейда и проверять, не было ли это вынужденным освобождением слота при закрытых Flex-слотах.
   - *Оценка реального билда*: при `"Стоило догрейдить"` всегда писать точное имя целевого апгрейда из `upgradeGraph`; при `"Ситуативный контр"` - имя вражеского героя/угрозы.
2. **Недостающие ключевые механики Deadlock (высокая ценность для игрока)**:
   - **Soul Urn & Sinner's Sacrifice (8-20 мин)**: разделить в `goldSources` ящики/статуи, Soul Urn и итем/абилка-золото (`gold_sources >= 13`); диагностировать просадку по темпу душ в окне `8-16м` с учетом урны и слот-машин.
   - **Flex-слоты и темп Walkers**: подсказывать, когда команда слишком поздно открыла 10-й/11-й слот (слот-лок на 9/9 к 18-й минуте как причина отставания по билду).
   - **Boon / Power Spikes (3 000 душ ультимейт и разрыв по уровню)**: отслеживать отставание по `player.level` и задержку ультимейта относительно медианного тайминга.
   - **Порядок прокачки способностей (с учетом архетипа билда!)**: починить `resolveRecommendedUnlockOrder` (по первому появлению в `abilityOrderTree`) и в будущем обусловливать рекомендации скилл-ордера на архетип билда (Gun vs Spirit), чтобы не советовать ган-билду максить спирит-скилл.
   - **Парирование против мили-угроз**: если враг нанес `>= 20%` мили-урона, а у игрока `0` попыток парирования (`parryAttempts === 0`), выдавать отдельный совет по таймингу Parry / `Rebuttal` (сейчас совет срабатывает только если игрок *пробовал* парировать и промахивался!).
   - **Персонализация "Системно vs Разовый сбой"**: вывести уже вычисленный `habitContext` (ограничив `playerHeroStats` последними 60-90 днями) прямо в карточки Top-3 - игрок сразу понимает, над какой **хронической привычкой** работать.

### 5.3 Анти-перегрузка UX: максимум пользы, минимум визуального шума

Принцип: **Progressive Disclosure (1 -> 3 -> детали по запросу)** - не прятать глубину, но убрать хаос и дубли:

1. **Единая система оценок (убрать конфликт `56/99` vs `68/100`)**:
   - В левой панели `MatchHeroDossier.vue` оставить: Герой, Грейд матча (`S+..F`, `score/99`), Роль, K/D/A, Души, Эффективность билда (`%`) и фильтр ранга. Убрать дублирующую 6-осевую матрицу из узкой боковой колонки (она уже доступна в поповере оценки на Обзоре).
   - Вверху вкладки `Коучинг` убрать 7-карточную полосу скоркардов (`CoachingOverview.vue:207-225`), перенеся оценку `XX/100` прямо в заголовок каждой из 5 диагностических секций.
2. **Фокус на "3 главных шага на следующий матч" + умное сворачивание (`Коучинг`)**:
   - Блок **Top-3 Action Plan** (`CoachingActionList.vue`) - главный фокус сверху, обогащенный бейджами `Системно / Разовый сбой` и `Влияние`.
   - Из 5 подробных секций (`Лайнинг`, `Экономика`, `Бой`, `Способности`, `Позиция`) **автоматически раскрывать только 1-2 проблемные** (`score < 65` или связанные с Top-3), а сильные секции (`>= 75`) показывать свернутыми в 1 строку: `Название · 84/100 · краткий итог · [Подробнее]`. Это снижает стартовую плотность на экране с **~80 цифр до ~22-25** при сохранении 100% глубины по клику.
3. **Устранение кросс-вкладочных дублей**:
   - В `ThreatInsights.vue` не дублировать карточки, уже показанные в Top-3 `Коучинга` (либо свернуть их в компактный маркер `"Вынесено в план роста №1"`), а счетчик на вкладке `Угрозы и враги` считать только по реальным проблемам (`severity !== 'low'`).
   - В `BuildComparison.vue` убрать полку из 4 дублирующих `BuildItemCard` (`Топ пропущенных предметов`), оставив либо компактную строку из 4 `ItemChip`, либо просто штампы `"Добрать"` в самой сетке рекомендуемого билда (минус 4 дубля карточек и 4 лишних поповера).
   - В `BuildItemCard.vue` развести роли: футер = сухие цифры (`62% пик · +1.4% WPA`), `:note` = исключительно **качественное "почему"** (против кого контр, какой порог `4.8k` закрывает, из чего грейдится). Вынести одно короткое пояснение метрики WPA в заголовок панели.
   - В `MatchVerdictPanel.vue` убрать дублирующую таблицу 3 линий (оставить одну строку `Линии: 2:1`, а полную разбивку оставить в `MatchTimelineChart`).

---

## 6. Дорожная карта внедрения (приоритеты)

- **Фаза P0 (Критические поломки данных и режимов)**:
  1. Изоляция новогодних / Broker / `disabled` / `corrupted` / `0-cost` / `hero-restricted` предметов в `catalog.ts`, `match-normalizer.ts`, `recommend-build.ts`, `build-evaluator.ts`, `candidate-pool.ts`, `investments.ts`, `coaching.ts`, `match-interactions.ts`, `advice.ts` (включая исправление `boughtAtS` для порченых предметов и отказ от `isAbilityRow` в `items[]` + `(flags & 1) !== 0`).
  2. Полное исправление Street Brawl (`gameMode === 4`): убрать `minAverageBadge`, поправить `resolveFlowMaxColumn`, отделить `cost: 9999` T5, добавить `isBrawlMode`-гварды в лайнинг/инвесты/порядок закупки и вес `economy` в рейтинге.
  3. Убрать `includeBuffMetrics: true` (или начать его использовать) + починить `HeroHitRate` vs `accuracy` и `maxAverageBadge` в `fetchHeroCoreAnalytics`.
- **Фаза P1 (Математическая точность моделей)**:
  1. Difference-in-Differences в `matchup-bayes.ts` (с `heroCountersStats` или бакет-базой) и корректная ковариация SE + нативный `standard_error` в state-WPA.
  2. Log-odds синергия относительно $p_H$ в `optimizer.ts`; pre-mitigation `outDmg`/`outByEnemySlot`, знаковые резисты и корректная формула `upgrade_aprounds`.
  3. Калибровка `match-ratings.ts`: дисперсия `utility` и ролевые суб-веса, `spiritShare`/`mystic` в `carry`, KP-guard сплит-пушеров, честный `classifyAbandons` + исключение ливеров из медиан + AFK-гвард.
  4. Исправление `detectEffectiveLane` (взаимный свап), `scaleEndBenchToDuration`, `resolveRecommendedUnlockOrder` и `turningPoint` (интерполяция конца + leverage-нормализация).
- **Фаза P2 (Качество и разнообразие советов + оптимизация билда)**:
  1. Синхронизация угроз `threat-profile.ts` <-> `candidate-pool.ts`, по-угрозная квота контр-пула, снятие двойного штрафа популярности, адаптивный `maxVitalitySlots`, 2-Opt в `optimizer.ts`, доработка `purchase-order.ts` (50% refund, Flex-слоты, 4 активки, общие компоненты).
  2. Конкретизация шаблонов `advice.ts` и `build-evaluator.ts` (киллеры, способности, тайминги, проданные предметы, целевые апгрейды, пассивность против мили, оба `4.8k` спайка, порог `42%`, `gold_sources >= 13`).
- **Фаза P3 (Снижение когнитивной нагрузки в UI)**:
  1. Вывод `habitContext` + `impactLabel` в `CoachingActionList.vue`.
  2. Снятие конфликта двойных скоркардов (`56/99` vs `68/100`), авто-сворачивание здоровых секций коучинга, дедупликация `ThreatInsights` и 4 пропущенных карточек в `BuildComparison`, унификация терминов/тона (`ты`, единицы WPA, расшифровка аббревиатур) и отдельный блок для предметов The Broker.
