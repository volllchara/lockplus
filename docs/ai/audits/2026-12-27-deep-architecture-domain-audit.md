# Глубокий архитектурный и доменный аудит `lock+`

## 1. Метаданные аудита и состояние проверок

- **Объект**: кодовая база `lock+` (`shared/analyzer/`, `server/`, `app/`, `tests/`)
- **Дата**: `2026-12-27`
- **Профиль**: `arch + code + runtime + verify` (`C01`-`C08`, `C09`, `C13`, `C14`, `C16`) с фокусом на децентрализацию, доменную математику и причинно-следственные связи
- **Сравнение с прошлым аудитом (`docs/ai/audits/2026-12-26-full-audit.md`)**: ранее найденные High-проблемы (`resolution: 0`, `raceWithAbort` для `inFlightScopedStats`, `role="group"` в SVG-графиках, `useCookie` в `useRecentMatches`, параллельный SSR `Promise.all`, кнопка повтора при `analysisError`, `UiPopover` `focusout` и динамические слушатели) уже исправлены. Ниже - новые подтверждённые доменные дефекты, архитектурные разрывы и регрессии, не вошедшие в прошлый аудит (плюс невыполненный долг по сложности).

### Статические анализаторы и тесты (read-only)

| Инструмент | Статус | Результат |
| --- | --- | --- |
| `nuxt typecheck` | PASS | 0 ошибок (3.85s) |
| `eslint .` | PASS с warnings | 0 ошибок, **8 warnings** (`sonarjs/cognitive-complexity` до **107**) |
| `stylelint "app/**/*.{scss,vue}"` | PASS | 0 ошибок, 0 предупреждений |
| `vitest run` | PASS | 10 файлов, 45 тестов passed (721ms) |

---

## 2. Executive Summary

| Severity | Всего | Confirmed Defect | Potential Risk |
| --- | :---: | :---: | :---: |
| **Critical** | 0 | 0 | 0 |
| **High** | 4 | 4 | 0 |
| **Medium** | 7 | 5 | 2 |
| **Low** | 3 | 2 | 1 |
| **Итого** | **14** | **11** | **3** |

**Главный системный вывод:**
Проблема проекта не ограничивается разбросанными советами - децентрализация породила 4 подтверждённых доменных дефекта в продакшене, потому что одна и та же сущность (пороги, EHP, расширение ранга, фактический набор предметов игрока, приоритет совета) вычисляется или проверяется в нескольких несвязанных местах:
1. В продакшене из пула оптимизатора (`44` слота) выпадают реальные предметы игрока -> искажаются `buildAlignmentScore`, `actualEhp`, LOO-оценки и коучинг по выживаемости.
2. Инсайт по спайку `4.8k` подставляет бонус итогового рекомендуемого билда (`22.4k+`) вместо бонуса порога `4 800`, и этот искажённый текст всегда перехватывает слот в Top-3 коучинга.
3. `HeroDossier` угадывает "авто-расширение ранга" сравнением разноформатных строк -> показывает ложный бейдж на 100% ручных фильтров и ~83% обычных матчей.
4. Разрыв между `BuildInsight`, `CoachingActionItem` и оптимизатором создаёт слепые зоны (`unspentAp`), потерю `suggestedItems` и дублирование советов в PDF.

---

## 3. Подтверждённые находки и причинно-следственные связи

### High

#### [HIGH] 1. Реальные предметы игрока молча выпадают из пула оптимизатора (`MAX_CANDIDATE_POOL = 44`), искажая скор, EHP и коучинг
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C06 Algorithmic Complexity
- **File & Location**: `shared/analyzer/recommend-build.ts:569, 636-697`, `shared/analyzer/optimizer.ts:938-980`, `shared/analyzer/coaching.ts:781-793`
- **Evidence**:
  ```text
  // recommend-build.ts:62, 569
  const MAX_CANDIDATE_POOL = 44
  if (budget >= 38000 && item.tier === 1 && retention < 0.3 && !isCriticalCounter)
    continue // нет исключения && !actualOwnedSet.has(item.id)

  // recommend-build.ts:660-692
  for (const entry of counterRanked.slice(0, 8)) pushUnique(entry.cand) // до 8 слотов
  const tierQuotas = [[1, 8], [2, 12], [3, 12], [4, 12]] // сумма = 44 слота
  for (const [tier, quota] of tierQuotas) { /* ... pushUnique(cand) ... */ }

  // Ensure player's actual owned items are in pool so local Leave-One-Out can score them
  for (const cand of candidatePool) {
    if (actualOwnedSet.has(cand.item.id)) pushUnique(cand) // selected.length уже равен 44
  }
  ```
- **Explanation**: В реальном каталоге Deadlock (>140 shopable-предметов) квоты по тирам (`8 + 12 + 12 + 12 = 44`) плюс резерв под контры (`8`) заполняют `selected` до `44/44` раньше цикла `actualOwnedSet`. Кроме того, строка `569` отбрасывает реальные T1-предметы игрока в лейте ещё до квотирования. `optimizer.ts` (`resolveUniqueIndices`) молча игнорирует `itemId`, отсутствующие в `C`.
- **Impact**: `scoreItemSubset(actualOwnedIds)` и `computeSubsetEhp(actualOwnedIds)` оценивают неполный билд (например, 8-9 предметов из 12): срабатывает штраф `underSpend`, теряются `slotFillBonus` и порог `4 800`, искусственно падают `utilityRatioPct`, `buildAlignmentScore` и `actualEhp`. Заниженный `actualEhp` уходит в `HeroDossier` и в `collectBuildActions` (`coaching.ts:781`), порождая ложный совет `"Недобор выживаемости"`, а для выпавших предметов `marginalImpact === null`. Unit-тесты не ловили дефект, потому что моковый каталог в `tests/analyzer/recommend-build.test.ts` содержит только 24 предмета (`24 < 44`).
- **Recommendation**: Добавить `!actualOwnedSet.has(item.id)` в фильтр строки `569`, а оценку фактического билда (`scoreItemSubset`, `computeSubsetEhp`, `computeLeaveOneOutImpacts`) отделить от 44-слотового лимита поиска Beam Search (оценивать произвольные `CandidateItem` игрока напрямую, не вытесняя кандидатов поиска). Добавить регрессионный тест с каталогом >60 предметов.

#### [HIGH] 2. Искажённый расчёт выгоды спайка 4.8k в `buildInsights` (и его доминирование в Top-3 коучинга)
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C04 Code Quality
- **File & Location**: `shared/analyzer/recommend-build.ts:1510-1524`, `shared/analyzer/coaching.ts:767-777`
- **Evidence**:
  ```text
  if (act.inDeadZoneBefore4800 && rec.hitSpike4800) {
    const missing = INVESTMENT_SPIKE_4800 - act.souls
    const gain = rec.bonusValue - act.bonusValue
    insights.push({
      id: `spike-4800-${slot}`,
      severity: 'high',
      title: `Не хватило ${missing.toLocaleString('ru-RU')} до спайка 4.8k ${slot.toUpperCase()}`,
      detail: `У тебя ${act.souls.toLocaleString('ru-RU')} (+${act.bonusValue}${act.bonusUnit}). Спайк 4 800 дал бы +${rec.bonusValue}${rec.bonusUnit} (+${gain}${rec.bonusUnit}).`,
  ```
- **Explanation**: `rec.bonusValue` - это бонус итоговой инвестиции рекомендуемого билда (например, `22 400` душ -> `+100%` Weapon Damage), а не бонус на пороге `4 800` (`+46%`). Аналогичный, но меньший перекос есть в `buildItemReasons` (`recommend-build.ts:1234-1237`) при `souls` в `6400..9600`.
- **Impact**: Пользователь получает ложное обещание вроде `"+100% (+82%)"` за добор `800` душ до `4.8k`. Поскольку `spike-4800` стоит первым в `buildInsights` с `severity: 'high'`, `collectBuildActions` (`coaching.ts:767`) всегда переносит его в Top-3 (`rankScore: 92`), вытесняя более критичные `anti-heal` и `anti-cc`.
- **Recommendation**: Вычислять бонус именно в точке `INVESTMENT_SPIKE_4800` через `evaluateInvestmentBonus(getCostBonusCurve(hero.costBonuses, slot), INVESTMENT_SPIKE_4800).bonus`.

#### [HIGH] 3. Ложный бейдж `"· авто-расширение"` в `HeroDossier` на 100% ручных фильтров и ~83% матчей
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C03 Regression
- **File & Location**: `app/components/HeroDossier.vue:26-34`, `app/pages/match/[id]/index.vue:115-120`, `shared/analyzer/ranks.ts:7-13`, `server/utils/deadlock-client.ts:1291-1314`
- **Evidence**:
  ```ts
  // match/[id]/index.vue:115-120
  const requestedRankLabel = computed(() => {
    if (selectedMinBadge.value)
      return RANK_FILTER_PRESETS.find(p => p.badge === selectedMinBadge.value)?.label ?? null // "Oracle I+ (81+)"
    return roster.value?.matchRank?.label ?? DEFAULT_FALLBACK_RANK_LABEL // напр. "Oracle V" (badge 85)
  })

  // HeroDossier.vue:26-29
  const expanded = Boolean(
    props.requestedRankLabel
    && props.requestedRankLabel !== props.analysis.statsFilterRank.label, // "Oracle I" (квантовано к 81)
  )
  ```
- **Explanation**: Сервер знает точно, произошло ли расширение ранга (`effectiveMinBadge < quantizeBadgeToTier(requestedMinBadge)`) или временного окна (`30d`), но не передаёт эти булевы флаги в `statsMeta`. UI пытается угадать факт расширения сравнением строк в разных форматах (`"Oracle I+ (81+)" !== "Oracle I"` и `"Oracle V" !== "Oracle I"`).
- **Impact**: Игрок видит ложную пометку `"· авто-расширение"` на 100% ручных фильтров и ~83% матчей с авто-рангом (все подранги II..VI).
- **Recommendation**: Возвращать явные флаги `rankTierExpanded: boolean` и `timeWindowExpanded: boolean` в `statsMeta` с сервера и удалить строковую эвристику `requestedRankLabel` из UI.

#### [HIGH] 4. Децентрализация конвейера советов (`BuildInsight` vs `CoachingActionItem` vs `reasons`) ведёт к противоречиям, слепым зонам и дублям
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C01 Architecture / C02 Consistency / C07 DRY
- **File & Location**: `shared/analyzer/recommend-build.ts:1497-1704`, `shared/analyzer/coaching.ts:451-492, 597-869`, `app/pages/match/[id]/index.vue:469-517`, `app/pages/match/[id]/card.vue:172-212`
- **Explanation**:
  1. `buildInsights` (`recommend-build.ts`) не имеет `rankScore`, только `severity` и жёсткий порядок `push`; `collectBuildActions` (`coaching.ts:767`) переупаковывает только первый `high`-инсайт с непустым `suggestedItems` и теряет сам массив `suggestedItems` (склеивая имена в строку).
  2. `pickSuggested(tag)` ищет только внутри `recommendedBuild`: если оптимизатор не взял антихил-слот, `BuildInsights.vue` выводит `"Нужен антихил"` без предложенных предметов, а `collectBuildActions` вообще пропускает этот `high`-инсайт.
  3. `avgUnspentAp >= 2.5` снижает оценку `abilities` до `-12` баллов и показывает жёлтый бейдж в `CoachingOverview.vue:221`, но не создаёт никакого совета в `collectAbilityAndPositionActions`.
  4. В `match/[id]/index.vue` билдовые инсайты (`4.8k`, основная ветка) лежат во вкладке `"Угрозы и враги"`, а в PDF `card.vue` `topActions` свёрстаны отдельно и дублируют билдовые советы из `BuildInsights`.
- **Impact**: Противоречивые и дублирующиеся советы, потеря структурированных предметов в коучинге, невозможность поддерживать правила в одном месте.
- **Recommendation**: Создать единый движок советов (`shared/analyzer/advice.ts`), генерирующий унифицированный пул ранжированных рекомендаций по всем 5 осям (`laning`, `economy`, `abilities`, `positioning`, `build`), из которого строятся и `topActions` (Top-3), и секционные выводы без дублирования.

---

### Medium

#### [MEDIUM] 5. Armor-mitigation paradox сохранился внутри `computeFocusPressure`
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C04 Code Quality
- **File & Location**: `shared/analyzer/threat-profile.ts:207-221, 266-280, 811-835`
- **Evidence**: `processEnemySummaryDamage` (`statType === 0`, урон после резистов) наполняет `agg.incomingByTeamSlot` для всей команды, а `processMitigatedSummaryDamage` (`statType === 3`, заблокированный урон) - нет.
- **Explanation**: Игрок с высокой бронёй снижает свой post-mitigation урон на 35-50%, из-за чего его `focusPressure` искусственно падает ниже `1.0x`.
- **Impact**: Оптимизатор снижает `defenseBoost`, `counterWeightMultiplier` и `defNeedWeight` именно тогда, когда игрок реально танчил фокус врага.
- **Recommendation**: В `processMitigatedSummaryDamage` добавлять `tp.finalValue` в `agg.incomingByTeamSlot` для всех `slots.teamSlots`, чтобы `focusPressure` считался по pre-mitigation урону.

#### [MEDIUM] 6. Две несовместимые формулы EHP показывают игроку противоречащие цифры на одном экране
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C02 Consistency / C07 DRY
- **File & Location**: `shared/analyzer/threat-profile.ts:648-680`, `shared/analyzer/recommend-build.ts:868`, `shared/analyzer/optimizer.ts:238-256`, `app/components/HeroDossier.vue:124`, `app/components/ThreatProfileCard.vue:313`
- **Explanation**: `threatProfile.playerCombatEhp` (`ThreatProfileCard` - `"Финальный EHP"`) использует реальный `targetPlayer.totals.maxHealth` (включая Vitality investment bonus `+9%..+66%` и статуи), а `optimizer.ts` (`HeroDossier` - `"EHP билда"`) считает `baseMaxHealth = (baseMaxHealth ?? 650) + level * 38` и не учитывает `% Base Health` от Vitality-инвестов.
- **Impact**: На одном экране отображаются два существенно разных значения EHP для одного билда, а оптимизатор недооценивает вклад Vitality-порогов (`4.8k`, `16k`) в EHP.
- **Recommendation**: Учитывать Vitality investment `% Base Health` внутри `evaluateCombatEhp` (`optimizer.ts`) и калибровать `baseMaxHealth` по `targetPlayer.totals.maxHealth` (вычитая бонусы фактических предметов и фактического Vitality-инвеста), чтобы `actualEhp` совпадал с `threatProfile.playerCombatEhp.weightedEhp`.

#### [MEDIUM] 7. Игнорирование `entry.isUpgraded` ложно трактует проапгрейженный предмет как "проданный к лейту"
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C03 Regression / C04 Code Quality
- **File & Location**: `shared/analyzer/match-normalizer.ts:457`, `shared/analyzer/recommend-build.ts:797-804, 1603-1621`
- **Explanation**: `match-normalizer.ts` декодирует `isUpgraded: soldTimeS > 0 && flags === 1`, но `recommend-build.ts:797` проверяет только `entry.soldTimeS - entry.gameTimeS >= 360` без `!entry.isUpgraded`.
- **Impact**: Проапгрейженный компонент с `anti_heal` получает статус "продан к лейту", ошибочно понижая серьёзность предупреждения антихила до `low`.
- **Recommendation**: Проверять `!entry.isUpgraded` при формировании `soldMidGameTags`.

#### [MEDIUM] 8. Частичное отравление 2-часового `heroAnalyticsCache` при сбоях ClickHouse + блокировка отмены запроса
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C01 Architecture / C13 Performance
- **File & Location**: `server/utils/deadlock-client.ts:1052-1200, 1292`, `server/api/match/[id]/analyze.get.ts:11-13, 159-167`
- **Explanation**: Все 8 ClickHouse-запросов в `fetchHeroCoreAnalytics` глотают ошибки (`.catch(() => [])`), но бандл кэшируется на **2 часа**, если успешен хотя бы один (`baselineStats.length > 0 || flowData !== null || wpaStats.length > 0`). Кроме того, `fetchHeroCoreAnalytics` не обёрнут в `raceWithAbort(promise, signal)` в `fetchRankFilteredHeroAnalytics:1292`, а в `analyze.get.ts` отсутствует `inFlightAnalysis` и используется FIFO вместо LRU.
- **Impact**: Временный `429`/`503` на `performanceCurve` или `abilityMaxFirstStats` на 2 часа отключает коучинг-бенчмарки для героя; быстрое переключение игрока блокирует старый HTTP-запрос до завершения всех 8 запросов.
- **Recommendation**: Отслеживать полноту бандла (полный -> TTL 2ч, частичный с ошибками -> короткий TTL 90с), обернуть `fetchHeroCoreAnalytics` в `raceWithAbort`, добавить `inFlightAnalysis` и LRU в `setBoundedCache` / `analysisCache`.

#### [MEDIUM] 9. Ограничение скалярного `directPrereq` в `purchase-order.ts` при многокомпонентных и 3-уровневых апгрейдах
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C04 Code Quality / C05 Cognitive Complexity
- **File & Location**: `shared/analyzer/purchase-order.ts:190-241, 360-366`
- **Explanation**: `directPrereq` хранит только один `CatalogItem | null` (перезаписывается при >=2 компонентах), а у промежуточного компонента в цепочке `T1 -> T2 -> T4` выставляется `upgradesInto: rec.item.name` (`T4`), перепрыгивая `T2`.
- **Impact**: При многокомпонентном рецепте второй компонент не гарантируется раньше апгрейда и дважды учитывается в `cumulativeSouls`; на 3-уровневой цепочке искажается стрелка `upgradesInto`.
- **Recommendation**: Хранить `prereqItems: CatalogItem[]`, проверять готовность всех компонентов в топологической сортировке, вычитать их суммарную стоимость в `incrementalCost` и ставить `upgradesInto: link.child.name`.

#### [MEDIUM] 10. Монолит `recommend-build.ts` (1704 строки) и 8 предупреждений когнитивной сложности ESLint
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C05 Cognitive Complexity / C01 Architecture
- **File & Location**: `shared/analyzer/recommend-build.ts` (`buildCandidatePool`: 107, `buildInsights`: 77, `analyzeMatchBuild`: 46, `evaluateActualBuild`: 25, `computeEmpiricalCategoryShare`: 24, `buildStatisticalProofReason`: 18), `shared/analyzer/purchase-order.ts:137` (95), `server/api/match/[id]/analyze.get.ts:62` (17)
- **Explanation**: Понижение `sonarjs/cognitive-complexity` до `warn` в `eslint.config.ts:41-51` закрепило монолитную структуру в `recommend-build.ts` (6 разнородных ответственностей). Дефекты #1, #2 и #7 возникли в двух самых сложных функциях (`107` и `77`).
- **Recommendation**: Разделить `recommend-build.ts` и `purchase-order.ts` на сфокусированные модули с когнитивной сложностью `<= 15` и вернуть правило в `error`.

#### [MEDIUM] 11. Рассеянные доменные пороги, дублирование math-утилит и UI-маппингов
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C07 DRY / C02 Consistency
- **File & Location**: `shared/analyzer/coaching.ts:26, 103, 290, 451, 562, 728`, `app/components/CoachingOverview.vue:70, 221, 276`, `app/components/InvestmentComparison.vue:10-14`, `app/components/EconomyCurveChart.vue:70-78`, `app/components/ThreatProfileCard.vue:46-52, 60`
- **Explanation**: Пороги (`burstDeaths >= 3`, `avgUnspentAp >= 2.5`, `4800/16000/28800`, фазы `9/20`) продублированы между `shared/` и `app/`; `clamp()` скопирована 5 раз, `computeMedian()` - 2 раза, `fallbackHero()` - 2 раза, `computeLobbyUnspentMedians()` вызывается дважды за один анализ; `priorityTone` / `severityTone` и извлечение ошибок API продублированы в UI.
- **Recommendation**: Вынести `shared/utils/math.ts`, `shared/constants/analysis-thresholds.ts`, `shared/utils/hero-fallback.ts` и общие UI-мапперы в `app/utils/formatters.ts`.

---

### Low

#### [LOW] 12. Мёртвый серверный endpoint `/api/matches/recent` и неиспользуемая нормализованная телеметрия
- **Finding Type**: Confirmed Defect
- **Confidence**: High
- **Category**: C04 Code Quality / C14 Security
- **File & Location**: `server/api/matches/recent.get.ts`, `server/utils/deadlock-client.ts:939-948, 1375-1408`, `shared/types/deadlock.ts:816-817, 872-880`
- **Explanation**: `/api/matches/recent` и `fetchRecentStandardMatches` нигде не вызываются; поля `NormalizedMatch` (`walkerUnlockTimesByTeam`, `objectives`, `midBoss`, `sampleTimesS`, `bannedHeroIds`, `heroBuildIds`, `imbuedAbilityId`) и все диагностические флаги `statsMeta.used*`, `coaching.usedPerformanceCurve` / `usedAbilityStats` не потребляются в UI/анализаторе.
- **Recommendation**: Удалить неиспользуемый endpoint (после согласования) и отображать в UI пометку при `usedPerformanceCurve === false` / `usedAbilityStats === false`.

#### [LOW] 13. Импорт серверных DTO в `app/` и две конкурирующие главные оценки в UI
- **Finding Type**: Confirmed Defect / Improvement Suggestion
- **Confidence**: High
- **Category**: C01 Architecture / C09 UI / UX
- **File & Location**: `app/pages/match/[id]/index.vue:2`, `app/components/MatchRoster.vue:2`, `app/components/HeroDossier.vue:98-132`
- **Explanation**: `MatchRosterResponse` и `MatchRosterPlayer` импортируются из `~~/server/api/match/[id].get` вместо `shared/types/deadlock.ts`. `HeroDossier` показывает только `buildAlignmentScore`, а общая 5-осевая оценка `coaching.scores.overall` скрыта во вкладке "Коучинг".
- **Recommendation**: Перенести типы ростера в `shared/types/deadlock.ts`; рассмотреть компактный вывод общей оценки матча рядом с оценкой билда в `HeroDossier`.

#### [LOW] 14. Пробелы в тестах `optimizer.ts`, `purchase-order.ts` и масштаб фикстур
- **Finding Type**: Potential Risk
- **Confidence**: High
- **Category**: C16 Testing
- **File & Location**: `tests/analyzer/recommend-build.test.ts`, `tests/analyzer/purchase-order.test.ts`, `shared/analyzer/optimizer.ts`
- **Explanation**: Нет выделенного `tests/analyzer/optimizer.test.ts` (990 строк ядра), в `purchase-order.test.ts` 1 тест, а каталог в `recommend-build.test.ts` содержит только 24 предмета (ниже `MAX_CANDIDATE_POOL = 44`).
- **Recommendation**: Добавить `tests/analyzer/optimizer.test.ts`, краевые кейсы в `purchase-order.test.ts` и регрессию с >60 предметами в `recommend-build.test.ts`.

---

## 4. Проверенные чистые области (Verified Clean)

- **Базовая математика `item-stats.ts` и `matchup-bayes.ts`**: мультипликативное сложение резистов/антихила, аддитивный shred DPS gain, Empirical Bayes shrinkage и inverse-variance state-conditioned WPA корректны и защищены от self-penalty и garbage-time бакетов.
- **Pre-mitigation реконструкция фаз (`threat-profile.ts:194-280`)**: гипотеза о двойном учёте `laneIn`/`phaseLane` опровергнута - сложение `statType === 0` и `statType === 3` корректно восстанавливает pre-mitigation урон по фазам.
- **Типобезопасность, SCSS/ITCSS/BEM/токены и безопасность**: `nuxt typecheck` (strict TS 6, ноль `any`), `stylelint` (0 нарушений), `vue/no-v-html` (0 нарушений), изоляция `shared/` (без импортов Vue/Nuxt/H3).
- **Исправления аудита 2026-12-26**: `resolution: 0`, `raceWithAbort` для `fetchNormalizedMatch` и `fetchScopedEnemyItemStats`, `useCookie` в `useRecentMatches`, `UiPopover` (`watch` + `onWatcherCleanup` + `focusout`), `role="group"` в SVG-графиках.
