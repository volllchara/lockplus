# Визуальный и UI/UX аудит LOCK+

- **Дата**: 2026-12-27
- **Область**: полный UI/UX, дизайн-система, типографика, состояния загрузки, адаптивность (`1440x900`, `1080x768`, `390x844`), PDF-отчёт (`card.vue`), русскоязычный копирайтинг и склонения.
- **Профиль аудита**: `ui` (`C09, C10, C11, C12, C15`) + живой рендер в Playwright на реальном матче `#157785345` (`Shiv`).

## Итоговая сводка

Всего зафиксировано **34 подтверждённых дефекта и несостыковки** (включая 9 исходных пунктов пользователя + 14 находок статического аудита + 11 находок живого браузерного аудита):

- **Critical**: 1 (развал сетки Коучинга на `1080px` до `14px` ширины ячеек `UiStat` и выход `"СПОСОБНОСТИ"` за границы карточки).
- **High**: 8 (нет прелоадера при поиске матча, обрезка всех 12 пилюль героев с `14px` до `8px` через `optical-text`, ложный бейдж `"4.8k закрыт"`, исчезновение `HeroDossier` и `UiSelect` при загрузке, `TTK -1с`, сломанная нумерация шагов в `"Закупка от 800"`, два противоречивых `"Боевой EHP"` на одном экране, русские склонения числительных).
- **Medium**: 17 (FOUT-моргание шрифтов + `Oswald Fallback` error + кириллица в `tabular-nums`, CLS-прыжок шапки `EconomyCurveChart`, тесные сетки `CoachingOverview`/`ThreatProfileCard`/`InvestmentComparison`, нативный `UiSelect` без стилей, 65+ захардкоженных отступов, `:hover` ломает полосу `ItemCard`, съезд кнопки в `MatchSearchForm` при ошибке, `UiPopover` клипается сверху, сломанная ветка таба `"Коучинг"`, узкие тексты загрузки, липкий сайдбар выше экрана `768px`, разная высота `UiInput` и `UiButton`, обрезанные мобильные табы `390px`, отрыв иконки `<Flame>` в `UiStat`, противоречие `0% pick` / `0.2% пик`, расхождение ранга в `HeroDossier` и селекте, грамматические ошибки).
- **Low**: 8 (разный цвет `+` в логотипе `LOCK+`, отсутствие hover на `DeathMapPlot`, CLS недавних матчей, print-сетки для `order`/`coaching`, дублирующиеся `alt`, 6 неиспользуемых токенов в `_tokens.scss`, дублирование кнопок `"Назад"` / `"Новый матч"`, слишком тёмный портрет `Haze`, предупреждение `h3` о `statusMessage`).

---

## Реестр находок

### 1. Состояния загрузки и навигация

| ID | Severity | Тип | Локация | Описание и решение |
| --- | --- | --- | --- | --- |
| A01 | High | Confirmed Defect | `app/components/MatchSearchForm.vue`, `app/pages/match/[id]/index.vue`, `app/app.vue` | При отправке Match ID нет прелоадера/спиннера, клиентская навигация заблокирована `await Promise.all`. Решение: `<NuxtLoadingIndicator />`, `loading` у `UiButton`, состояние отправки в `MatchSearchForm`, `lazy: true` для клиентской загрузки состава. |
| A02 | High | Confirmed Defect | `app/pages/match/[id]/index.vue:393-419` | `HeroDossier` скрывается по `v-if="analysis && !analysisLoading"`. При смене героя или ранга сайдбар прыгает на ~380px, а фокус с `UiSelect` сбрасывается в `body`. Решение: сохранять `HeroDossier` при перезагрузке с приглушением (`is-loading`). |
| A03 | Medium | Confirmed Defect | `app/pages/match/[id]/index.vue:425,159`, `card.vue:82` | Текст `"Считаем оптимальный билд под пик врагов..."` описывает только билд, хотя загружается весь разбор. Решение: обобщить формулировки загрузки и ошибок. |
| A04 | Medium | Confirmed Defect | `app/pages/match/[id]/index.vue:113-128,467-483` | При отсутствии `analysis.coaching` вкладка `"Коучинг"` всё равно отображается и проваливается в `v-else` (панель угроз), ломая `aria-controls`. Решение: фильтровать вкладку при отсутствии `coaching` и синхронизировать `tab` в `route.query`. |
| A05 | Low | Potential Risk | `app/pages/index.vue:46-62` | Появление `.recent-strip` в `onMounted` смещает центрированную форму поиска (CLS). Решение: стабильное вертикальное выравнивание или резерв высоты. |

### 2. Типографика, шрифты и дизайн-система

| ID | Severity | Тип | Локация | Описание и решение |
| --- | --- | --- | --- | --- |
| B01 | Medium | Confirmed Defect | `app/assets/scss/_fonts.scss`, `nuxt.config.ts:32-69` | `font-display: swap` вызывает FOUT-моргание при reload; `Oswald Fallback` на Linux падает со статусом `error`; `ibm-plex-mono-500` не в `preload`, а `ibm-plex-mono-600` предзагружен впустую на главной. Решение: `font-display: optional`, добавить fallback-шрифты Linux и preload для `500`. |
| B02 | Medium | Confirmed Defect | `app/assets/scss/_mixins.scss:8-11`, `_fonts.scss:62-82` | `IBM Plex Mono` не содержит кириллицы, поэтому `@include tabular-nums` на русских подписях смешивает шрифты. Решение: перевести `tabular-nums` на `IBM Plex Sans` с `font-variant-numeric: tabular-nums` (и отдельный миксин `mono-code` для латинских кодов). |
| B03 | High | Confirmed Defect | `app/assets/scss/_mixins.scss:28-31`, `MatchRoster.vue:365`, `Button.vue:62`, `Badge.vue:42` | `optical-text` (`text-box-edge: cap alphabetic`) + `overflow: hidden` срезает выносные элементы букв: все 12 пилюль героев обрезаны по высоте с `14px` до `8px` (`Grev Talon`, `Billv`, `Vvper`). Решение: удалить `optical-text`, использовать `line-height: 1.2` + flex-центрирование. |
| B04 | Medium | Confirmed Defect | `app/assets/scss/_tokens.scss`, все компоненты | 65+ захардкоженных отступов (`2px`-`12px`), 2 микро-кегля `< 12px` (`ItemCard.vue:299`, `EconomyCurveChart.vue:414`), 6 неиспользуемых токенов, дубль `--font-poster` / `--font-display`. Решение: нормализовать отступы/токены, зафиксировать правила в `docs/design-system.md`. |
| B05 | Medium | Confirmed Defect | `app/components/ui/Input.vue`, `Button.vue` | `.ui-input__wrap` выше `UiButton` на 2px (`40px` vs `38px`, `46px` vs `44px`) из-за бордера обёртки. Решение: задать высоту `--control-*` на `.ui-input__wrap` (`box-sizing: border-box`). |
| B06 | Low | Confirmed Defect | `app/layouts/default.vue:101`, `HeroDossier.vue:240` | Логотип `LOCK+` использует разный цвет `+` (`--color-weapon` в шапке vs `--color-soul` в PDF). Решение: унифицировать на `--color-weapon`. |

### 3. Сетки, плотность, Container Queries и визуальные баги

| ID | Severity | Тип | Локация | Описание и решение |
| --- | --- | --- | --- | --- |
| C01 | Critical | Confirmed Defect | `app/components/CoachingOverview.vue`, `match/[id]/index.vue` | При `1080px` `.workspace__main` сжимается до `677px`, а viewport media queries оставляют 2 колонки Коучинга + `190px` карту + 2 колонки `UiStat` -> ячейки сжимаются до `14px`, `"СПОСОБНОСТИ"` вылезает за рамку, 13/15 лейблов обрезаны. Решение: перевести `.workspace__main` и внутренние панели на CSS Container Queries (`@container`), убрать 3-колоночную давку. |
| C02 | Medium | Confirmed Defect | `app/components/EconomyCurveChart.vue:167-183,338-360` | При наведении на точки графика readout прыгает с 1-й строки на 2-ю (CLS дёргает страницу). Решение: зафиксировать `.delta-chart__head` в 2 стабильные строки. |
| C03 | High | Confirmed Defect | `app/components/InvestmentComparison.vue:98-110` | Бейдж `"4.8k закрыт"` проверяет `investments.recommended` вместо `investments.actual`. Решение: проверять `investments.actual[track.key].hitSpike4800`. |
| C04 | Medium | Confirmed Defect | `app/components/ui/Select.vue` | Нативный `<select>` открывает нестилизованный системный dropdown ОС. Решение: кастомный доступный Listbox в токенах LOCK+. |
| C05 | Medium | Confirmed Defect | `app/components/ItemCard.vue:230-258` | `border-color` в `:hover` и `--status-replace` затирает цветную левую полосу категории (`weapon`/`vitality`/`spirit`). Решение: задавать `border-top/right/bottom-color` отдельно от `border-left-color`. |
| C06 | Medium | Confirmed Defect | `app/components/MatchSearchForm.vue:87-98` | При ошибке валидации на десктопе `align-items: flex-end` сдвигает кнопку `"Разобрать"` вниз на уровень текста ошибки. Решение: `align-items: flex-start` + выравнивание кнопки по контролу. |
| C07 | Medium | Confirmed Defect | `app/components/ui/Popover.vue:121-135` | Поповер всегда открывается вверх (`bottom: calc(100% + 6px)`), закрывая вкладки/край экрана. Решение: авто-позиционирование вверх/вниз в зависимости от доступного места. |
| C08 | Medium | Confirmed Defect | `app/pages/match/[id]/index.vue:604-614` | Липкий `.workspace__rail` высотой `857px` не помещается в `768px` экран ноутбука. Решение: `max-height: calc(100dvh - var(--space-lg)); overflow-y: auto;`. |
| C09 | Medium | Confirmed Defect | `app/components/ui/Segmented.vue:115-129` | На `390px` вкладки обрезаются на полуслове (`"УГРОЗЬ"`) без индикатора прокрутки. Решение: компактнее кегль/gap на мобильных + аккуратный адаптив. |
| C10 | Medium | Confirmed Defect | `app/components/CoachingOverview.vue:338-345`, `Stat.vue:76-85` | Иконка `<Flame>` в `Парирования` переносится на отдельную строку над текстом из-за `flex-wrap: wrap`. Решение: обернуть пару иконка+текст в `inline-flex; align-items: center; gap`. |
| C11 | Medium | Potential Risk | `app/components/ThreatProfileCard.vue`, `InvestmentComparison.vue`, `DeathMapPlot.vue` | Тесные сетки на `1080px` (Container Queries решают), бледная подложка карты смертей (`opacity: 0.26`), нет hover-подсветки на точках карты. |
| C12 | Low | Potential Risk | `app/pages/match/[id]/card.vue`, `app/pages/index.vue` | Нет `@media print` сеток для `.order-stage__list` и `.coaching-print__grid`; портрет `Haze` в `.hero-frieze` слишком тёмный; дублирование кнопок `"Назад"` и `"Новый матч"`. |

### 4. Данные, русские склонения, копирайтинг и a11y

| ID | Severity | Тип | Локация | Описание и решение |
| --- | --- | --- | --- | --- |
| D01 | High | Confirmed Defect | `shared/analyzer/coaching.ts`, `recommend-build.ts`, `match/[id]/index.vue`, `DeathMapPlot.vue` | Сломанные склонения числительных (`"3 ранних смертей"`, `"1 смертей"`, `"7 слота защиты"`, `"1 цели"`, `"1 точек"`). Решение: создать `shared/utils/pluralize.ts` + unit-тесты и применить везде. |
| D02 | High | Confirmed Defect | `app/components/DeathMapPlot.vue:95` | Вывод `TTK -1с` при неизвестном TTK. Решение: показывать TTK только при `timeToKillS > 0`. |
| D03 | High | Confirmed Defect | `shared/analyzer/purchase-order.ts:39-48` | Шаги в `"Закупка от 800"` идут не по порядку номеров (`#4, #6, #7` -> `#5, #8`). Решение: гарантировать монотонность стадий по порядку шагов. |
| D04 | High | Confirmed Defect | `HeroDossier.vue:95`, `ThreatProfileCard.vue:300` | Два разных числа (`4 473` vs `11 285`) под одинаковой подписью `"Боевой EHP"` + резисты с 2 знаками (`48.34%`). Решение: развести термины (`"EHP билда"` vs `"Финальный EHP"`) и округлить проценты. |
| D05 | Medium | Confirmed Defect | `recommend-build.ts`, `coaching.ts`, `ItemCard.vue`, `formatters.ts`, `deadlock-client.ts` | Ошибка рода (`"Нужен снятие"`), `4,800` через запятую, `0.75 sigma`, `<= 3.5с`, `->` в UI, `"перерастяжения"`, `0% pick` vs `0.2% пик`, пробел перед запятой в `summary`, смешение `pick/пик`, `Early Game/Линия`, `ё/е`, пробелов перед `с`/`м`. |
| D06 | Medium | Confirmed Defect | `HeroDossier.vue`, `match/[id]/index.vue` | Противоречие ранга `Emissary I+` в карточке и `Аверага (Archon I+)` в селекте при авто-расширении выборки. Решение: добавить пояснение при расхождении. |
| D07 | Low | Confirmed Defect | `CoachingOverview.vue`, `MatchRoster.vue`, `EnemyItemsList.vue`, `ItemCard.vue`, `ItemChip.vue` | Дублирующие `alt` на иконках рядом с тем же видимым текстом. Решение: `alt=""` + `aria-hidden="true"` для декоративных иконок. |
| D08 | Low | Confirmed Defect | `server/utils/deadlock-client.ts:230-250` | Предупреждение `h3` о длинном `statusMessage`. Решение: передавать текст ошибки в `message` (и короткий ASCII/короткий `statusMessage` при необходимости). |
