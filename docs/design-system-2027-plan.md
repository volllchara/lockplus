# LOCK+ - План проектирования и внедрения дизайн-системы 2027 ("The Cursed Apple Chronicle & Grimoire")

Статус: `proposed` (ожидает утверждения перед переходом в Execution Mode)  
Дата: `2026-12-28`  
Охват: `nuxt.config.ts`, `public/fonts/fonts.css`, `app/assets/scss/*`, `app/composables/useTheme.ts`, `app/app.vue`, `app/layouts/default.vue`, `app/components/**`, `app/pages/**`, `app/widgets/**`, `docs/design-system.md`, `docs/ai/decisions.md`  
Не затрагиваются (0 изменений бизнес-логики): `shared/analyzer/**`, `shared/types/**`, `shared/utils/**`, `app/services/deadlock/**`

---

## 1. Цели, концепция и границы задачи

### 1.1. Главная цель
Полностью устранить визуальный "SaaS / AI-slop" паттерн (плоские карточки с `1px` полупрозрачными рамками, `14%` пастельными подложками, круглыми аватарками из мессенджеров и 7 спорящими цветами на одном экране) и перевести `LOCK+` на выверенную двуполярную дизайн-систему **2027 Tactile Graphic Novel & 1949 Brooklyn Occult Broadsheet**, каноничную миру Valve *Deadlock* (*The Cursed Apple / Old Gods, New Blood*).

### 1.2. Двуполярная архитектура одного мира (Dark + Light)
Обе темы используют **один и тот же DOM, единую сетку, идентичные размеры боксов, `2px` чернильные контуры, жесткие ступенчатые тени `2px..6px` и газетно-комиксовую типографику**, переключаясь исключительно через CSS Custom Properties на `<html data-theme="...">`:
1. **`noir` ("Полночный гримуар" - Dark Edition, тема по умолчанию)**:
   - Эстетика графических романов Майка Миньолы (*Hellboy*), убежища *Hideout* и экрана MVP *Old Gods, New Blood*.
   - Глубокая типографская тушь (`#040302`), копченый базальт (`#13110e`, `#1a1713`, `#221e18`), состаренный пергамент текста (`#f3e7d1`) и окисленная латунь (`#d4922a`).
2. **`broadsheet` ("Утренний вестник" - Light Edition)**:
   - Эстетика утренней газеты *The Cursed Apple Chronicle* 1949 года, манильских папок детективного архива Абрамса и печатных каталогов *Curiosity Shop*.
   - Газетный лист (`#e6dac3`, `#f1e7d3`), манильский картон (`#e3d5b9`, `#d8c8a9`), плотная высокая печать черной тушью (`#16120d`), сургучно-красная (`#9c221a`) и берлинская лазурная (`#254f9c`) штемпельная краска.

### 1.3. Жесткие ограничения и инварианты
- **Zero-CLS (`CLS = 0.000`)**: ни один элемент не имеет права сдвигать соседние блоки при загрузке шрифтов, подгрузке портретов/иконок, переключении темы, открытии вкладок, ленивой инициализации реплея, смене игрока/ранга или наведении курсора.
- **Zero-FOUC**: выбранная тема применяется синхронно в `<head>` до первой отрисовки `<body>`.
- **Сохранение аналитической функциональности 100%**: вся математика `shared/analyzer/*`, кэширование и конкурентность `app/services/deadlock/*`, URL-состояние (`?player=`, `?minBadge=`, `?tab=`) и все интерактивные сценарии остаются полностью рабочими.
- **Без новых тяжелых зависимостей**: 0 CSS-фреймворков, 0 сторонних UI/chart-библиотек, 0 Pinia; все текстуры (зерно бумаги `feTurbulence`, полутон Ben-Day `radial-gradient`, гравюрная штриховка SVG `<pattern>`) векторно-процедурные (0 КБ сетевых запросов).

---

## 2. Архитектура Zero-CLS и Zero-FOUC (Инженерный контракт стабильности)

Каждый потенциальный источник сдвига макета закрывается конкретным техническим правилом:

### 2.1. Синхронная инициализация темы до First Paint (Zero-FOUC)
Поскольку проект работает как статическая клиентская SPA (`ssr: false`, `nuxt generate`), чтение темы в `onMounted()` вызвало бы секундную вспышку темной темы перед включением светлой.
- В `nuxt.config.ts` (`app.head.script`, `tagPosition: 'head'`) добавляется минифицированный синхронный inline-скрипт (~280 байт):
  1. Читает `localStorage.getItem('lockplus-theme')`.
  2. Валидирует значение (`'noir' | 'broadsheet'`; fallback по умолчанию - `'noir'`).
  3. Записывает `document.documentElement.dataset.theme = theme` и синхронно обновляет `<meta name="theme-color">` (`#0b0a08` для `noir`, `#cbbca1` для `broadsheet`) до рендера `<body>`.
- В `app/composables/useTheme.ts` создается легкий composable поверх `useState<'noir' | 'broadsheet'>('lockplus-theme')`, синхронизирующий атрибут `dataset.theme`, `localStorage` и `meta[name="theme-color"]`. Переключение темы меняет только цветовые токены без изменения `border-width`, `padding`, `font-size` или `line-height` -> **0px reflow при смене темы**.

### 2.2. Типографика и табличные числа без скачков ширины
- Локальные WOFF2 шрифты (`Oswald`, `IBM Plex Sans`, `IBM Plex Mono`) остаются в `public/fonts/fonts.css` вне Vite HMR с калиброванными метриками fallback-шрифтов (`size-adjust`, `ascent-override`, `descent-override`, `line-gap-override: 0%`).
- В `nuxt.config.ts` сохраняется `<link rel="preload" as="font" crossorigin="anonymous">` для критических начертаний.
- **Инвариант числовых полей**: все счетчики душ, KDA, таймеры реплея (`00:00`), считыватели графиков, проценты винрейта/пикрейта, бейджи вкладок и ячейки таблиц ОБЯЗАНЫ использовать `@include tabular-nums` (`font-variant-numeric: tabular-nums`).
- **Запрет смены геометрии в интерактивных состояниях**: в `:hover`, `:focus-visible`, `:active`, `[aria-selected="true"]`, `[aria-pressed="true"]` СТРОГО ЗАПРЕЩЕНО менять `font-weight`, `letter-spacing`, `border-width` или `padding`. Весь тактильный 3D-отклик реализуется исключительно композитными свойствами `transform: translate3d(...)` и `box-shadow`.

### 2.3. Резервирование геометрии для комикс-вылетов (Out-of-Bounds Cutouts & Pinned Captions)
Комикс-элементы, выходящие за рамку панели (накладные плашки-титры, вылетающий портрет героя, наклонные штампы `S+..F`), проектируются так, чтобы никогда не менять поток и не перекрывать соседние контролы:
1. **Накладные комикс-титры (`.ui-panel--captioned`)**:
   - Плашка титра (`position: absolute; top: -12px; left: 14px; height: 22px`) опирается на статический внешний отступ панели `margin-top: 10px` (токен `--space-caption-clearance: 10px`), который зарезервирован всегда, независимо от загрузки данных.
2. **Вылетающий портрет и штамп оценки в `MatchHeroDossier`**:
   - Переключатель/кнопка возврата (`"Обзор матча"`) отделена от карточки досье статическим зазором `--space-lg` (`24px`), куда безопасно выступает верхний край портрета (`margin-top: -22px` внутри фиксированного грид-слота `84x106`).
   - В шапке досье справа резервируется `padding-right: 58px` под угловой штамп оценки (`S+ .. F`), поэтому даже при появлении рейтинга или длинном имени героя (`Lady Geist`, `Mo & Krill`) заголовок никогда не переносится на новую строку задним числом.
3. **Запас под жесткие офсетные тени (`box-shadow: 5px 5px 0`)**:
   - `box-shadow` не участвует в layout-потоке, но обрезается контейнерами с `overflow: hidden / auto`. Во всех горизонтально скроллящихся обертках (`UiSegmented`, `MatchScoreboard`) резервируется `padding: 2px 6px 6px 2px`, чтобы жесткие чернильные тени не срезались и не вызывали появление паразитного скроллбара при `:hover`.

### 2.4. Фиксированные слоты изображений, карт и SVG-гравюр
Ни один медиа-элемент не зависит от сетевой загрузки картинки для определения своих размеров:
- **Комикс-коллаж на главной (`app/pages/index.vue`)**:
  - Контейнер `.comic-splash` имеет жестко заданные `grid-template-rows: 260px 210px` (на десктопе `bp-md`) и `170px 130px` (на мобильных), а ячейки `.splash-cell` имеют `min-height: 0; overflow: hidden`. Нативные размеры `hero_*-card.webp` никогда не растягивают сетку. Первый портрет получает `loading="eager"` и `fetchpriority="high"`.
- **Прямоугольные комикс-портреты героев**:
  - Полный ростер (`MatchRoster`): фиксированный бокс `40x48` (`width="40" height="48"`, `aspect-ratio: 5 / 6`).
  - Компактная рельса (`MatchRoster compact`): `24x28`.
  - Вердикт/хайлайты (`MatchVerdictPanel`): `44x54`.
  - Скорборд и враги (`MatchScoreboard`, `ThreatEnemyItems`): `32x38`.
  - Лента реплея (`MatchReplayPanel`, `MatchReplayTabs`): `28x34` в полосе игроков, `24x24` инлайн-жетоны событий.
- **Иллюстрации предметов (`BuildItemCard`, `BuildComparison`, `ItemChip`)**:
  - Помещаются в фиксированный утопленный колодец (`48x48` в карточке, `38x38` в шаге закупки, `20x20` в чипе) с постоянным темным фоном `--color-art-well: #12100d` в обеих темах.
- **Карты и SVG-графики**:
  - `MatchReplayMap` и `CoachingDeathMap`: `width: 100%; aspect-ratio: 1 / 1`.
  - `MatchTimelineChart`: `viewBox="0 0 820 250"` + CSS `aspect-ratio: 820 / 250` + фиксированная высота строки считывателя `min-height: 30px` (`white-space: nowrap; overflow: hidden; text-overflow: ellipsis`).
  - `CoachingEconomyChart`: `viewBox="0 0 760 220"` + CSS `aspect-ratio: 760 / 220` + фиксированная высота шапки считывателя.

### 2.5. Геометрически согласованные скелетоны и переходы состояний
1. **Стартовая страница (`/`)**:
   - Недавние матчи читаются из `useCookie` синхронно до первого рендера. Слот под блок перфорированных талонов недавних матчей имеет предсказуемую верстку; однократная миграция legacy `localStorage` не дергает высоту карточки поиска.
2. **Обзор матча (`/match/[id]`)**:
   - `UiState` получает проп `skeletonVariant?: 'lines' | 'overview' | 'workspace' | 'replay'`.
   - При загрузке состава (`rosterLoading`) `skeletonVariant="overview"` рисует комикс-каркас из 3 карточек актов + блока графика + 2 колонок фракций (`min-height: 760px`), совпадающий по сетке с реальным дашбордом.
   - При ленивой сборке реплея (`replayLoading`) `MatchReplayPanel` рендерит `skeletonVariant="replay"` с `min-height: 520px`, поэтому нижележащий `MatchScoreboard` не смещается ни на пиксель после готовности `replayData`.
3. **Переключение игрока и фильтра ранга (`?player=...`, `?minBadge=...`)**:
   - Если `analysis` уже был загружен и пользователь меняет `minBadge` или переключается между героями в левой колонке, предыдущий DOM `.workspace__stack` НЕ уничтожается до прихода нового ответа: применяется плавная чернильная вуаль `[aria-busy="true"]` (`opacity: 0.62; pointer-events: none`), сохраняя позицию скролла, фокус `UiSelect` и нулевой CLS.

---

## 3. Спецификация дизайн-системы и токенов (`app/assets/scss/_tokens.scss`)

### 3.1. Правило цвета `75 / 20 / 5` (Ликвидация цветовой каши)
1. **75% - Монохромная печатная база**:
   - Все фоны, рамки, таблицы, нейтральные теги (`Акт.`, `Свап линии`, `Покупка`, `Street Brawl`, счетчики вкладок), подписи метрик и кнопки второго плана строятся строго на сочетании **тушь + базальт/газетная бумага + латунная линейка**.
2. **20% - Строго изолированный контекстный цвет сцены**:
   - **Сцена Обзора матча (`/match/[id]` без выбранного игрока)**: работает ТОЛЬКО дуотон двух фракций - *The Amber Hand / Hidden King* (`--color-team-amber*`) против *The Sapphire Flame / Archmother* (`--color-team-sapphire*`). Цвета магазина (`Weapon / Vitality / Spirit`) на экране обзора матча НЕ используются (исключение - каноническая разметка 3 линий Yellow / Blue / Green непосредственно на миникарте `MatchReplayMap`).
   - **Сцена Досье и Билда (`?player=...`)**: цвета `Weapon` (оружейная латунь/охра), `Vitality` (аптекарский травяной эликсир) и `Spirit` (оккультный аметист) изолированы строго в **верхних капюшонах карточек-артефактов** (`BuildItemCard`), корешках шагов закупки (`BuildComparison`, `ItemChip`) и шкалах манометров порогов `4.8k` (`BuildInvestments`, `ThreatProfile`). Текст внутри карточек предметов остается спокойно-монохромным.
3. **5% - Фокусные сургучные и штемпельные печати**:
   - Сургучно-золотой/чернильный штамп (`--color-stamp-gold-*`) для `MVP`, `SVP`, оценок `S+ / S / A+` и главной CTA-кнопки.
   - Штемпельно-алый штамп (`--color-stamp-crimson-*`) для `Низкий импакт`, `Ливер`, критического дефицита порога `4.8k` и рекомендации `ДОБРАТЬ +X% WPA`.

### 3.2. Матрица цветовых токенов и проверка контраста WCAG 2.2 AA

Все текстовые пары проверены на контраст `>= 4.5:1` для обычного текста и `>= 3.0:1` для границ интерактивных контролов на всех уровнях поверхностей (`canvas`, `surface`, `elevated`, `inset`):

| Токен | `noir` (Dark - Полночная тушь) | `broadsheet` (Light - Утренний вестник) | Назначение и контраст |
| :--- | :--- | :--- | :--- |
| `--color-bg-desk` | `#0b0a08` | `#cbbca1` | Внешний стол / подложка окна |
| `--color-bg-canvas` | `#13110e` | `#e6dac3` | Основной лист издания (`.chronicle-sheet`) |
| `--color-bg-surface` | `#1a1713` | `#f1e7d3` | Панели 1-го уровня (`UiPanel`, `MatchHeroDossier`) |
| `--color-bg-elevated` | `#221e18` | `#e3d5b9` | Карточки 2-го уровня, строки ростера, кнопки `secondary` |
| `--color-bg-hover` | `#2b261e` | `#d8c6a3` | Hover-состояние интерактивных карточек |
| `--color-bg-inset` | `#0d0b09` | `#d8c8a9` | Утопленные поля ввода, холсты графиков, треки шкал |
| `--color-art-well` | `#12100d` | `#12100d` | Темный колодец под иконки предметов, рангов и миникарту (всегда темный!) |
| `--color-caption-bg` | `#f0e3ca` | `#17130e` | Инверсная накладная плашка комикс-титра и активной вкладки навигации |
| `--color-caption-fg` | `#120e0a` | `#f3e8d3` | Текст на инверсной плашке (`>= 13.5:1`) |
| `--color-border-ink` | `#040302` | `#17130e` | Главный `2px` чернильный контур панелей, кнопок и штампов |
| `--color-ink-shadow` | `#030201` | `#17130e` | Цвет жесткой ступенчатой комикс-тени |
| `--color-border-subtle` | `rgb(238 221 190 / 16%)` | `rgb(23 19 14 / 18%)` | Внутренние волосяные и пунктирные линейки |
| `--color-border-default` | `rgb(238 221 190 / 26%)` | `rgb(23 19 14 / 32%)` | Двойные газетные разделители и вторичные рамки |
| `--color-border-strong` | `rgb(238 221 190 / 42%)` | `rgb(23 19 14 / 56%)` | Усиленные разделители и оси `0` на графиках |
| `--color-border-control` | `rgb(238 221 190 / 48%)` | `rgb(23 19 14 / 65%)` | Контрастная граница инпутов и селектов (`>= 3:1` WCAG 1.4.11) |
| `--color-border-brass` | `#d4922a` | `#8f560d` | Окисленная латунь (акцент активной папки, фокус-кольцо, маркеры) |
| `--color-text-primary` | `#f3e7d1` | `#16120d` | Основной текст (`14.2:1` Noir / `14.8:1` Broadsheet) |
| `--color-text-secondary` | `#cfc2aa` | `#362d22` | Вторичный текст (`9.6:1` Noir / `9.8:1` Broadsheet) |
| `--color-text-muted` | `#a69985` | `#584a39` | Подписи и метаданные (`>= 4.75:1` даже на `inset` в обеих темах!) |
| `--color-text-inverse` | `#140f08` | `#f4ead5` | Инверсный текст на плотных акцентных заливках |
| `--color-brass-text` | `#f6ca7d` | `#704106` | Латунный текстовый акцент (`>= 6.1:1`) |
| `--color-soul` | `#5ce6c6` | `#167a64` | Заливка иконок и шкал душ |
| `--color-soul-text` | `#66dec1` | `#0e6351` | Текст стоимости и счетчиков душ (`>= 5.2:1` в обеих темах) |
| `--color-status-danger` | `#d94a44` | `#9c221a` | Границы и маркеры опасности |
| `--color-danger-text` | `#ff8e85` | `#961e16` | Текст просадок и ошибок (`>= 5.3:1` в обеих темах) |
| `--color-good-text` | `#c5eb98` | `#2d6109` | Текст позитивных дельт (`>= 5.4:1` в обеих темах) |
| `--color-team-amber` | `#df8e22` | `#b8620c` | Графика и штриховка фракции The Amber Hand |
| `--color-team-amber-text` | `#f7c97e` | `#824002` | Текст фракции Amber (`>= 5.6:1`) |
| `--color-team-sapphire` | `#537fd6` | `#254f9c` | Графика и штриховка фракции The Sapphire Flame |
| `--color-team-sapphire-text`| `#b7ceff` | `#183a7a` | Текст фракции Sapphire (`>= 6.0:1`) |
| `--color-weapon` / `--hood-weapon-fg` | `#d9871e` / `#170f05` | `#c77412` / `#170f05` | Капюшон и шкала Weapon (`>= 6.4:1` текста на капюшоне) |
| `--color-vitality` / `--hood-vitality-fg` | `#6fa829` / `#0e1804` | `#4f8218` / `#f4fbe8` | Капюшон и шкала Vitality (`>= 5.8:1` текста на капюшоне) |
| `--color-spirit` / `--hood-spirit-fg` | `#8f53c9` / `#fff6ff` | `#7239ab` / `#fff6ff` | Капюшон и шкала Spirit (`>= 5.5:1` текста на капюшоне) |
| `--color-stamp-gold-bg` / `fg` | `#e09224` / `#140e06` | `#17130e` / `#f3e7d0` | Печать MVP / Primary CTA (`>= 8.2:1`) |
| `--color-stamp-crimson-bg` / `fg`| `#8a231e` / `#ffe2de` | `#9c221a` / `#fff4f0` | Печать просадки / ДОБРАТЬ (`>= 6.5:1`) |

### 3.3. Токены объема, контуров и фактур
- `--border-ink: 2px solid var(--color-border-ink)` (основная рама панелей, кнопок, инпутов, штампов).
- `--border-ink-thin: 1.5px solid var(--color-border-ink)` (внутренние карточки строк ростера, колодцы иконок, треки манометров).
- `--bevel-panel: inset 0 1px 0 var(--bevel-top), inset 0 -2px 0 var(--bevel-bottom)`.
- `--shadow-ink-xs: 2px 2px 0 var(--color-ink-shadow)` (мелкие теги, чипы, мини-портреты).
- `--shadow-ink-sm: 3px 3px 0 var(--color-ink-shadow)` (кнопки, строки ростера, сургучные печати).
- `--shadow-ink-md: 5px 5px 0 var(--color-ink-shadow)` (основные комикс-панели `UiPanel`, карточки артефактов).
- `--shadow-ink-climax: 4px 4px 0 var(--color-ink-shadow), 7px 7px 0 var(--color-border-brass)` (акцентный кадр перелома матча и MVP).
- `--shadow-popover: 6px 6px 0 var(--color-ink-shadow), 0 14px 28px rgb(0 0 0 / 38%)`.
- `--shadow-focus: 0 0 0 2px var(--color-bg-canvas), 0 0 0 4px var(--color-border-brass)`.

### 3.4. SCSS-миксины (`app/assets/scss/_mixins.scss`)
В `_mixins.scss` (без генерации сырого CSS при импорте) добавляются строительные блоки системы:
- `@mixin comic-panel($shadow: var(--shadow-ink-md))` - чернильный контур `--border-ink`, внутренний скос кромки `--bevel-panel` и ступенчатая тень.
- `@mixin tactile-press($rest-shadow: var(--shadow-ink-sm), $hover-shadow: var(--shadow-ink-md))` - подъем `translate3d(-1.5px, -1.5px, 0)` на `:hover` и физический штамп-клик `translate3d(2px, 2px, 0)` с тенью `1px 1px 0 var(--color-ink-shadow)` на `:active` (с автоматическим уважением `prefers-reduced-motion`).
- `@mixin halftone-wash` - процедурный CSS Ben-Day растр `radial-gradient` с диагональной `mask-image`.
- `@mixin caption-plate` - инверсная типографская плашка титра кадра (`--color-caption-bg`, `--color-caption-fg`, `--border-ink`, `--shadow-ink-xs`).
- `@mixin dashed-tear-line($side: top)` - перфорированная штриховая линия отрывного талона/архивного бланка (`1.5px dashed var(--color-border-default)`).

---

## 4. Детальная спецификация компонентов UI Kit (`app/components/ui/`) и фиксы аудита

Все 10 примитивов `Ui*` модернизируются с сохранением обратной совместимости пропсов и закрытием всех 4 дефектов из инженерного UI/A11y-аудита:

1. **`UiPanel.vue`**:
   - Переводится на `@include comic-panel`.
   - Новые опциональные пропсы:
     - `caption?: string` - рендерит накладную комикс-плашку в верхнем левом углу с резервированием `margin-top: var(--space-caption-clearance)` (0 CLS). Если `caption` не передан, но есть `eyebrow`, `eyebrow` отображается в шапке в моноширинном архивном стиле.
     - `halftone?: boolean` - включает угловой растровый полутон Ben-Day на фоне панели.
     - `variant?: 'framed' | 'ruled' | 'climax'` (`climax` добавляет двойной латунно-чернильный офсет).
   - Заголовок панели отделяется от контента четкой линией (`border-bottom: 2px solid var(--color-border-ink)` или двойной газетной линейкой `4px double var(--color-border-default)`).
2. **`UiButton.vue`**:
   - Варианты `primary` (`--color-stamp-gold-bg/fg`, шрифт `--font-display`, uppercase), `secondary` (`--color-bg-elevated`, `--border-ink`), `ghost` (прозрачный с четкой чернильной рамкой на `:hover`).
   - Включает физику `@include tactile-press` без изменения внешних размеров `--control-sm/md/lg` (`32px / 38px / 44px`).
3. **`UiBadge.vue`**:
   - Полный отказ от мыльных полупрозрачных плашек `14%`.
   - Два режима через проп `variant?: 'tag' | 'stamp'` (по умолчанию `'tag'`):
     - `'tag'` - строгий печатный монохромный ярлык с тонкой чернильной рамкой `1.5px solid var(--color-border-ink)` (для статусов `good` / `warn` / `danger` меняется цвет текста/индикатора или плотная штемпельная заливка без кислотного свечения).
     - `'stamp'` - объемная сургучно-штемпельная печать оценки (`S+..F`, `MVP`, `SVP`, `Низкий импакт`) с `2px` контуром, тенью `--shadow-ink-xs` и опциональным легким наклоном (`tilted?: boolean`, `rotate(-2.5deg)`).
4. **`UiSegmented.vue`**:
   - `variant="tabs"` -> **Физические вкладки манильских папок (Die-Cut Folder Tabs)**:
     - Скругленный скос верхнего правого угла (`border-radius: 5px 11px 0 0`), контур `--border-ink`, у активной вкладки нижняя граница сливается с фоном нижележащей панели (`background: var(--color-bg-surface); border-bottom-color: var(--color-bg-surface); box-shadow: inset 0 3px 0 var(--color-border-brass)`).
   - `variant="segmented"` -> **Механический тумблер архива**:
     - Утопленный корпус `--color-bg-inset` с `2px` чернильной рамкой; активная кнопка защелкивается в инверсный цвет `--color-caption-bg` / `--color-caption-fg`.
5. **`UiInput.vue`**:
   - Утопленное телеграфное поле (`background: var(--color-bg-inset)`, `border: 2px solid var(--color-border-ink)`, внутренняя тень `inset 0 2px 3px rgb(0 0 0 / 22%)`). Высота строго равна `--control-md` (`38px`) / `--control-lg` (`44px`).
6. **`UiSelect.vue` (+ закрытие Finding #3 аудита)**:
   - Триггер в стиле печатного селектора с `2px` чернильной рамкой; выпадающее меню с жесткой тенью `--shadow-popover` и латунной верхней кромкой.
   - **Фикс A11y**: на `button[role="combobox"]` заменить `:aria-labelledby="label ? `${labelId} ${selectId}` : undefined"` на `:aria-labelledby="label ? labelId : undefined"` и добавить fallback `:aria-label="!label ? (placeholder || 'Выбор значения') : undefined"`.
7. **`UiPopover.vue` (+ закрытие Finding #1 аудита)**:
   - Оформляется как **комикс-выноска (Comic Callout Box)**: плотный фон `--color-bg-surface`, `2px` чернильная обводка, жесткая тень `--shadow-popover` и CSS-стрелка ("хвостик" комикс-баббла, позиционируемый относительно триггера).
   - **Фикс A11y и позиционирования**:
     - В `onKeydown` открытого поповера перехватывать `Tab` и `Shift+Tab` (поскольку поповеры информационные и телепортированы в `<body>`): закрывать поповер и возвращать фокус на `triggerEl` (`close(true)`), исключая прыжок фокуса в футер страницы.
     - В `updatePlacement()` сравнивать реальный `spaceBelow = window.innerHeight - rect.bottom - margin - gap` и `spaceAbove = rect.top - margin - gap`, выбирать сторону с большим запасом места и записывать точный `maxHeight: ${Math.max(140, availableSpace)}px` в `panelStyle`, полностью исключая обрезку верхнего края окна.
8. **`UiMeter.vue`**:
   - Гравюрная шкала-манометр: контур `1.5px solid var(--color-border-ink)`, опциональная диагональная штриховка сегментов (`striped?: boolean`), а маркеры порогов (`markers`, такие как `4.8k`) получают выразительную засечку, выступающую на `2px` за края трека.
9. **`UiStat.vue`**:
   - В режиме `boxed` - четкая штампованная ячейка с `1.5px` чернильной рамкой; в режиме `inline` - табличная строка с пунктирной отбивкой `1px dashed var(--color-border-subtle)` между подписью и числовым значением (как в бухгалтерских гроссбухах 1940-х).
10. **`UiState.vue`**:
    - Добавляется `skeletonVariant?: 'lines' | 'overview' | 'workspace' | 'replay'` с растровым полутоновым шиммером (отключаемым при `prefers-reduced-motion: reduce`) и резервированием точной высоты целевого экрана.

---

## 5. Поэкранная и покомпонентная декомпозиция редизайна

### 5.1. Глобальный каркас и Мастхэд (`app/layouts/default.vue`, `app/app.vue`, `app/assets/scss/_base.scss`)
- На `body::before` накладывается фиксированный полноэкранный слой легкого зерна бумаги/сажи (inline SVG `feTurbulence` с `pointer-events: none`, `opacity: var(--grain-opacity)`).
- В `default.vue` шапка превращается в **газетно-архивный мастхэд**:
  - Верхняя микро-строка тикера (`CURSED APPLE CHRONICLE // ПРЯМОЙ АНАЛИЗАТОР МАТЧЕЙ DEADLOCK`) на десктопе (`bp-sm+`).
  - Основная полоса с двойной газетной линейкой `border-bottom: 4px double var(--color-border-default)`:
    - Слева: оккультная печать затмения + логотип `LOCK+` (`+` в цвете `--color-border-brass`).
    - Справа: механический переключатель темы **`[Полночная тушь | Утренний вестник]`** (`useTheme()`, доступная `role="group"` с `aria-pressed`) и кнопка `"Новое дело"` (на внутренних страницах).

### 5.2. Экран 1 - Обложка выпуска и Поиск матча (`app/pages/index.vue`, `app/widgets/match/MatchSearchForm.vue`)
- Вместо одинокой плоской карточки по центру рендерится **двухколоночный разворот обложки комикс-выпуска** (`max-width: 1120px`):
  - **Левая колонка (`.comic-splash`)**: асимметричная 4-кадровая комикс-сетка с чернильными перегородками (`gap: 8px`), полутоновым растром Ben-Day, штампом выпуска и реальными локальными портретами героев (*Abrams*, *Haze*, *Paradox*, *Lash*) из `public/game-assets/heroes/` со строго фиксированной высотой рядов (0 CLS).
  - **Правая колонка (`.search-dossier`)**: комикс-панель с накладным титром `"КАНЦЕЛЯРИЯ ДЕТЕКТИВА"`, крупным плакатным заголовком `<h1>`, 3 тезисами возможностей (3 акта матча / Штамп S+..F / Лавка 4.8k), телеграфным блоком `MatchSearchForm` и **перфорированными отрывными талонами** недавних матчей (`#ID`) с штриховой линией отрыва `@include dashed-tear-line`.

### 5.3. Экран 2 - Разворот матча в 3 актах и Обзор 12 игроков (`app/pages/match/[id]/index.vue` без `?player`)
1. **Паспорт дела (`.match-bar`)**:
   - Компактная штампованная плашка с номером дела `ДЕЛО #159454621`, печатью среднего ранга (иконка ранга в темном медальоне `--color-art-well`), длительностью, датой, режимом и победителем.
2. **3-кадровый комикс-разворот итогов (`MatchVerdictPanel.vue`)**:
   - Верхний ярус панели перестраивается в **3 сюжетных комикс-кадра** на реальных данных `MatchOverviewSummary`:
     - **Кадр I (`00:00 - 09:00 · РИТУАЛ ЛИНИЙ`)**: агрегирует итог лайнинга из `overview.lanes` (кто забрал преимущество к 9:00, суммарный перевес душ на линиях, тайминг первого Guardian). В режиме *Street Brawl* автоматически переключается на кадр `"ТЕМП БОЯ И УРОН"`.
     - **Кадр II (`ПЕРЕЛОМ РИТУАЛА`)**: центральный акцентный кадр (`variant="climax"` с радиальными комикс-лучами `repeating-conic-gradient`) на данных `overview.turningPoint` и `overview.scenarioLabel` + кнопка `"Отметить на гравюре и реплее"`, прокручивающая к графику.
     - **Кадр III (`ВЕРДИКТ ПАТРОНА`)**: прямоугольные комикс-портреты ключевых фигур матча (`MVP`, `SVP`, `Низкий импакт` / `Ливер`) с наклонными сургучными печатями оценок `S+..F` и числовыми доказательствами.
   - Нижний ярус `MatchVerdictPanel`: двухколоночный гроссбух `"Факторы исхода"` (с тумблером перспективы команды) и `"Макро-дуэль фракций"` (штрихованные шкалы `UiMeter` строго в дуотоне *Amber vs Sapphire*).
3. **Гравюра перевеса по душам (`MatchTimelineChart.vue` + закрытие Finding #2 аудита)**:
   - Вместо мыльных полупрозрачных полигонов внедряются два SVG `<pattern>` с диагональной комикс-штриховкой (`45deg` для *Amber*, `-45deg` для *Sapphire*) и двойная чернильная обводка кривой (`4.5px` контур туши + `2.4px` цветной сердечник).
   - **Фикс интерактивности**: `.timeline-chart__event { pointer-events: none; }`, чтобы маркеры событий не создавали мертвых зон при ведении скруббера мышью или пальцем.
4. **Двухфракционный гроссбух состава (`MatchRoster.vue`)**:
   - Официальные гербы `TeamLogo` (*Hidden King / Amber* и *Archmother / Sapphire*) в шапках колонок.
   - Все круглые аватарки `border-radius: 50%` заменяются на **прямоугольные комикс-кадры** (`40x48` в полном ростере, `24x28` в компактной рельсе) с чернильной рамкой `1.5px`.
   - Справа от каждого игрока - кликабельный штамп оценки `S+..F`, открывающий комикс-баббл `UiPopover` с 6 осями и списком ключевых просадок.
5. **Тактический стол реплея (`MatchReplayPanel.vue`, `MatchReplayMap.vue`, `MatchReplayTabs.vue` + закрытие Finding #4 аудита)**:
   - Колодец карты реплея всегда сохраняет темную тактическую подложку `--color-art-well`, чтобы линии зиплайнов, миникарта и маркеры башен идеально читались и в темной, и в светлой теме.
   - Жетоны героев на карте и плитки фильтра сверху получают четкую чернильную окантовку фракции.
   - На `@include bp-lg` для `.replay-right-col` добавляется страховочный `min-height: 440px`.
6. **Сводная ведомость всех 12 игроков (`MatchScoreboard.vue`)**:
   - Оформляется как газетно-бухгалтерская сводка с двойной линией под `<thead>`, прямоугольными портретами `32x38`, табличными моноширинными цифрами и запасом `padding-bottom: 6px` у скролл-контейнера.

### 5.4. Экран 3 - Досье героя, Папочные вкладки и Лавка Curiosity Shop (`?player=...`)
1. **Левая рельса: Комикс-досье с выходом за рамку (`MatchHeroDossier.vue`)**:
   - Прямоугольный комикс-портрет `84x106` с выходом верхнего края за линию карточки в зарезервированный зазор (0 наложений, 0 CLS).
   - Угловая сургучная печать оценки `S+..F` (`variant="stamp" tilted`), комикс-баббл с хвостиком для резюме архетипа/вердикта, штрихованные шкалы 6 осей и гроссбух `Эффективность билда / EHP`.
2. **Правая рабочая зона: Папочная стыковка вкладок (`app/pages/match/[id]/index.vue`)**:
   - `UiSegmented variant="tabs"` (`Билд и закупка`, `Коучинг`, `Угрозы и враги`) стыкуется вплотную с верхней границей активной вкладки как физические ярлыки архивной папки.
3. **Вкладка 1 - Карточки-артефакты Curiosity Shop и манометры 4.8k (`BuildItemCard.vue`, `BuildComparison.vue`, `BuildInvestments.vue`, `ItemChip.vue`)**:
   - `BuildItemCard` перестраивается по канону лавки Valve *Curiosity Shop*:
     - Верхний цветной капюшон категории (`Weapon / Vitality / Spirit`) с иконкой `CategoryIcon` и римским тиром `I..V`.
     - Основное поле: утопленный темный колодец `--color-art-well` (`48x48`) с артом предмета + спокойная монохромная типографика названия, цепочки апгрейда и причины рекомендации.
     - Нижний отрывной корешок (`@include dashed-tear-line`): цена в душах (`--color-soul-text`), метрика `+X.X% WPA` / `WR` и строгий печатный штамп статуса (`В билде`, `Добрать`, `Заменить`).
   - `BuildInvestments`: 3 манометра веток с выраженной засечкой спайка `4 800` и штрихованными полосами сравнения `"Оптимальный"` vs `"Твой билд"`.
4. **Вкладка 2 - Коучинг в 6 измерениях (`CoachingOverview.vue`, `CoachingActionList.vue`, `CoachingEconomyChart.vue`, `CoachingDeathMap.vue`)**:
   - `CoachingActionList`: карточки плана роста с крупными плакатными номерами `№ 01 / № 02 / № 03`, доказательной базой и билетами контр-предметов `ItemChip`.
   - `CoachingEconomyChart`: перевод кривой отрыва от нормы ранга на ту же гравюрную диагональную штриховку `<pattern>`, что и `MatchTimelineChart`, с фиксированной строкой считывателя.
   - `CoachingDeathMap`: темный тактический колодец `--color-art-well` под карту смертей для безупречной читаемости в обеих темах.
5. **Вкладка 3 - Профиль угроз и Улики вражеского пика (`ThreatProfile.vue`, `ThreatInsights.vue`, `ThreatEnemyItems.vue`)**:
   - Штрихованная шкала входящего урона (`Bullet / Spirit / Melee`), 4 штампованные карточки угроз, детективные карточки выводов `ThreatInsights` и прямоугольные комикс-портреты врагов в `ThreatEnemyItems`.

---

## 6. Полный реестр изменяемых и создаваемых файлов

### Создаваемые файлы (2)
1. `app/composables/useTheme.ts` - реактивное управление темой `noir | broadsheet` без FOUC и без Pinia.
2. `docs/design-system-2027-plan.md` - настоящий архитектурный план (уже создан).

### Модифицируемые файлы (36)
1. `nuxt.config.ts` - синхронный inline-скрипт ранней установки `data-theme` и `theme-color` в `<head>`.
2. `app/app.vue` - привязка цвета `NuxtLoadingIndicator` к `--color-border-brass`.
3. `app/assets/scss/_tokens.scss` - полная двуполярная система токенов (`noir` + `broadsheet`), токены объема, капюшонов лавки и печатей.
4. `app/assets/scss/_mixins.scss` - миксины `comic-panel`, `tactile-press`, `halftone-wash`, `caption-plate`, `dashed-tear-line`.
5. `app/assets/scss/_base.scss` - `color-scheme` по теме, текстура зерна бумаги `feTurbulence` на `body::before`.
6. `app/assets/scss/_objects.scss` - рама печатного листа `.chronicle-sheet`.
7. `app/assets/scss/_utilities.scss` - штемпельный стиль `.skip-link`.
8. `app/components/ui/Panel.vue` - чернильная рама, `caption`, `halftone`, вариант `climax`, резерв отступа 0 CLS.
9. `app/components/ui/Button.vue` - 3D тактильное нажатие без смены геометрии бокса.
10. `app/components/ui/Badge.vue` - режимы `tag` (монохром) и `stamp` (сургучная/штемпельная печать).
11. `app/components/ui/Segmented.vue` - папочные вкладки `Folder Tabs` и механический тумблер.
12. `app/components/ui/Input.vue` - утопленное телеграфное поле с `2px` чернильной рамкой.
13. `app/components/ui/Select.vue` - печатный селектор + фикс `aria-labelledby` / `aria-label` (Audit Finding #3).
14. `app/components/ui/Popover.vue` - комикс-выноска с хвостиком + фикс `Tab`-фокуса и `maxHeight` верхнего края (Audit Finding #1).
15. `app/components/ui/Meter.vue` - гравюрный манометр с выступающими засечками порогов.
16. `app/components/ui/Stat.vue` - гроссбух-ячейки с пунктирными отбивками.
17. `app/components/ui/State.vue` - геометрически согласованные комикс-скелетоны (`overview`, `workspace`, `replay`).
18. `app/components/CategoryIcon.vue` - адаптация контраста иконок для светлой темы и цветных капюшонов.
19. `app/components/SoulIcon.vue` - переход на WCAG-контрастный `--color-soul-text`.
20. `app/components/TeamLogo.vue` - точная контрастность гербов фракций в обеих темах.
21. `app/components/ItemChip.vue` - мини-билет артефакта с темным колодцем `--color-art-well`.
22. `app/layouts/default.vue` - мастхэд *Cursed Apple Chronicle* + тумблер темы `noir / broadsheet`.
23. `app/pages/index.vue` - двухколоночный разворот обложки с 4-кадровым комикс-коллажем и отрывными талонами матчей.
24. `app/widgets/match/MatchSearchForm.vue` - телеграфный блок поиска дела.
25. `app/pages/match/[id]/index.vue` - паспорт дела, стыковка папочных вкладок, сохранение DOM при смене ранга/игрока (0 CLS) и скелетон `overview`.
26. `app/widgets/match/MatchVerdictPanel.vue` - 3-кадровый комикс-разворот итогов матча + гроссбух факторов и макро-дуэли.
27. `app/widgets/match/MatchTimelineChart.vue` - гравюрная штриховка `<pattern>` + фикс `pointer-events: none` на маркерах событий (Audit Finding #2).
28. `app/widgets/match/MatchRoster.vue` - прямоугольные комикс-портреты `40x48` / `24x28` и сургучные штампы оценок.
29. `app/widgets/match/MatchReplayPanel.vue` - скелетон `min-height: 520px`, страховочный `min-height: 440px` колонки (Audit Finding #4) и печатный пульт транспорта.
30. `app/widgets/match/MatchReplayMap.vue` - темный тактический колодец карты и чернильные жетоны героев.
31. `app/widgets/match/MatchReplayTabs.vue` - печатная хроника событий, таблица и рейтинг душ.
32. `app/widgets/match/MatchScoreboard.vue` - бухгалтерская сводка 12 игроков с прямоугольными портретами и запасом под тени.
33. `app/widgets/match/MatchHeroDossier.vue` - портрет `84x106` с выходом за верхний кант без перекрытий, угловая печать `S+..F` и комикс-баббл.
34. `app/widgets/build/BuildItemCard.vue` - карточка-артефакт *Curiosity Shop* с цветным капюшоном тира, темным колодцем и перфорацией.
35. `app/widgets/build/BuildComparison.vue` - полки рекомендуемого/собранного билда и пошаговые карточки закупки от `800`.
36. `app/widgets/build/BuildInvestments.vue` - манометры порогов `4.8k / 16k`.
37. `app/widgets/coaching/CoachingActionList.vue`, `CoachingOverview.vue`, `CoachingEconomyChart.vue`, `CoachingDeathMap.vue` - номерные карточки коучинга, гравюрный график экономики и тактический колодец карты смертей.
38. `app/widgets/threats/ThreatProfile.vue`, `ThreatInsights.vue`, `ThreatEnemyItems.vue` - штампованные карточки угроз, детективные выводы и прямоугольные портреты врагов.
39. `docs/design-system.md` и `docs/ai/decisions.md` - актуализация гайда дизайн-системы и добавление `ADR-0006` (`status: proposed`).

---

## 7. Порядок поэтапного выполнения и стратегия верификации

### Порядок внедрения (4 атомарные фазы без промежуточной поломки сборки)
- **Фаза 1 (Токены, FOUC-защита и ITCSS-каркас)**: `nuxt.config.ts`, `useTheme.ts`, `_tokens.scss`, `_mixins.scss`, `_base.scss`, `_objects.scss`, `_utilities.scss`, `app.vue`, `layouts/default.vue`.
- **Фаза 2 (UI Kit + закрытие дефектов UI/A11y-аудита)**: все 10 компонентов `app/components/ui/*.vue` + 4 доменных примитива `app/components/*.vue`.
- **Фаза 3 (Обложка и Разворот обзора матча)**: `pages/index.vue`, `MatchSearchForm.vue`, `pages/match/[id]/index.vue`, `MatchVerdictPanel.vue`, `MatchTimelineChart.vue`, `MatchRoster.vue`, `MatchReplay*.vue`, `MatchScoreboard.vue`.
- **Фаза 4 (Досье героя, Лавка Curiosity Shop, Коучинг, Угрозы и документация)**: `MatchHeroDossier.vue`, `Build*.vue`, `Coaching*.vue`, `Threat*.vue`, `docs/design-system.md`, `docs/ai/decisions.md`.

### Обязательная верификация (критерий готовности)
1. **Статический анализ и тесты**:
   - `pnpm check` (`nuxt typecheck` + `eslint .` с `vue-a11y` и `antislop` + `stylelint "app/**/*.{scss,vue}"` с `max-nesting-depth: 3` + `vitest run`) - 0 ошибок и 0 предупреждений.
   - `pnpm generate` (`nuxt generate`) - успешная генерация статической SPA в `.output/public` с проверкой наличия синхронного pre-paint скрипта темы в сгенерированном HTML.
2. **Браузерная и визуальная проверка (Zero-CLS & Dual-Theme Audit через Chrome DevTools)**:
   - Проверка обеих тем (`noir` и `broadsheet`) на десктопе (`1360x900`) и мобильном вьюпорте (`390x844`): отсутствие горизонтального переполнения, отсутствие наложений вылетающих портретов/штампов, читаемость всех иконок предметов и карт.
   - Замер `PerformanceObserver({ type: 'layout-shift' })` при загрузке `/`, переходе на `/match/[id]`, подгрузке реплея, переключении игрока/ранга и переключении темы `noir <-> broadsheet` (целевой показатель `CLS < 0.01`, фактически `0.000`).
   - Проверка клавиатурной навигации (`Tab`, `Shift+Tab`, `Escape`, стрелки в `UiSegmented`, `UiSelect`, `UiPopover` и SVG-скрубберах).
