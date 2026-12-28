# LOCK+ Design System Guide ("The Cursed Apple Chronicle & Grimoire")

Единое руководство по двуполярной дизайн-системе `LOCK+` 2027 (Tactile Graphic Novel & 1949 Brooklyn Occult Broadsheet): токены, темы `noir` / `broadsheet`, инварианты Zero-CLS / Zero-FOUC и примитивы UI Kit (`app/components/ui/`).

---

## 1. Архитектура стилей (ITCSS + Cascade Layers)

Глобальные стили собираются в `app/assets/scss/main.scss` в строгом порядке:

1. **Settings**: статический `public/fonts/fonts.css` (локальные WOFF2 с калиброванными fallback-метриками) и `_tokens.scss` (CSS Custom Properties для `:root[data-theme='noir']` и `:root[data-theme='broadsheet']`).
2. **Cascade Layers**: `@layer reset, base, objects;` (`_reset.scss` -> `_base.scss` -> `_objects.scss`). В `_base.scss` подключается процедурное зерно бумаги (`body::before`, `feTurbulence`), в `_objects.scss` - газетная рама `.chronicle-sheet`.
3. **Components**: неслоистые `<style lang="scss" scoped>` в `.vue` файлах (всегда перебивают `@layer`).
4. **Utilities**: `_utilities.scss` (`.sr-only`, `.skip-link`, `prefers-reduced-motion`) - единственный файл, где разрешен `!important`.

Инструменты (`_breakpoints.scss`, `_mixins.scss`) авто-инжектятся через `vite.css.preprocessorOptions.scss.additionalData` и не должны генерировать сырой CSS.

### Миксины системы (`app/assets/scss/_mixins.scss`)

- `@include comic-panel($shadow)`: `2px` чернильный контур `--border-ink`, скос кромки `--bevel-panel` и жесткая ступенчатая тень.
- `@include tactile-press($rest-shadow, $hover-shadow)`: композитный 3D-отклик (`translate3d` + `box-shadow`) без смены геометрии бокса, с автоматическим отключением при `prefers-reduced-motion: reduce`.
- `@include halftone-wash`: процедурный Ben-Day растр (`radial-gradient` + диагональная маска).
- `@include caption-plate`: инверсная типографская плашка комикс-титра.
- `@include dashed-tear-line($side)`: штриховая перфорация талонов и корешков карточек.

---

## 2. Двуполярные темы и правило цвета `75 / 20 / 5`

Обе темы разделяют единый DOM, геометрию боксов, толщину контуров `2px` и типографику, переключаясь исключительно через `<html data-theme="noir | broadsheet">` и `useTheme()`:

- **`noir` ("Полночный гримуар", по умолчанию)**: тушь `#040302`, базальт `#13110e / #1a1713 / #221e18`, пергамент `#f3e7d1`, окисленная латунь `#d4922a`.
- **`broadsheet` ("Утренний вестник")**: газетный лист `#e6dac3 / #f1e7d3`, манильский картон `#e3d5b9 / #d8c8a9`, высокая печать тушью `#16120d`, сургуч `#9c221a` и берлинская лазурь `#254f9c`.
- **Zero-FOUC**: синхронный inline-скрипт в `nuxt.config.ts` (`app.head.script`, `tagPosition: 'head'`) выставляет `data-theme` и `meta[name="theme-color"]` до первого рендера `<body>`.

### Правило цвета `75 / 20 / 5`

1. **75% - Монохромная печатная база**: фоны, рамки, таблицы, нейтральные ярлыки `UiBadge variant="tag"`, кнопки второго плана.
2. **20% - Изолированный контекстный цвет сцены**:
   - На экране обзора матча (`/match/[id]` без `?player`) используется дуотон фракций **Amber vs Sapphire** (`--color-team-amber*` / `--color-team-sapphire*`).
   - Внутри досье игрока (`?player=...`) цвета магазина (**Weapon / Vitality / Spirit**) изолированы в верхних капюшонах `BuildItemCard`, корешках `ItemChip` / `BuildComparison` и манометрах `BuildInvestments` / `ThreatProfile`.
3. **5% - Фокусные сургучные печати (`UiBadge variant="stamp"`)**: `MVP`, `SVP`, оценки `S+..F`, `Низкий импакт`, `Ливер`, `Добрать` и главная CTA-кнопка.
4. **Темный колодец артов (`--color-art-well: #12100d`)**: иконки предметов, ранговые медальоны, портреты героев и тактические карты (`MatchReplayMap`, `CoachingDeathMap`) всегда лежат на темной подложке в обеих темах.

---

## 3. Типографика, контуры и отступы

- `--font-display` (`Oswald`, 600-700): плакатные заголовки, капюшоны тиров, штампы, бренд `LOCK+`.
- `--font-sans` (`IBM Plex Sans`, 400-700): основной UI-текст и пояснения.
- `--font-mono` (`IBM Plex Mono`, 500-600): табличные числа (`@include tabular-nums`), титры, таймеры, KDA, души, метаданные.
- Минимальный размер шрифта: `--text-2xs` (`0.75rem` / `12px`).
- Жесткие контуры и тени: `--border-ink` (`2px`), `--border-ink-thin` (`1.5px`), `--shadow-ink-xs` (`2px 2px 0`), `--shadow-ink-sm` (`3px 3px 0`), `--shadow-ink-md` (`5px 5px 0`), `--shadow-ink-climax`.
- Отступ под накладные комикс-титры: `--space-caption-clearance: 10px`.
- Высоты контролов (`box-sizing: border-box`): `--control-sm: 32px`, `--control-md: 38px`, `--control-lg: 44px`.

---

## 4. UI Kit примитивы (`app/components/ui/`)

Доменные виджеты обязаны переиспользовать `Ui*` примитивы:

- `UiPanel`: чернильная рама (`variant="framed" | "ruled" | "climax"`), опциональная накладная плашка `caption` с резервированием `margin-top` (0 CLS), угловой растр `halftone` и двойная газетная линейка заголовка.
- `UiButton`: варианты `primary`, `secondary`, `ghost` с `@include tactile-press` и неизменной геометрией бокса.
- `UiBadge`: режимы `variant="tag"` (печатный монохромный ярлык) и `variant="stamp"` (сургучная печать с опциональным `tilted`).
- `UiSegmented`: `variant="tabs"` (вырубные вкладки манильских папок) и `variant="segmented"` (механический тумблер с инверсным активным сегментом).
- `UiInput`: утопленное телеграфное поле с `2px` чернильной рамкой.
- `UiSelect`: печатный Listbox с жесткой тенью `--shadow-popover` и корректной A11y-связью `aria-labelledby` / `aria-label`.
- `UiPopover`: комикс-выноска с хвостиком, динамическим `maxHeight` от доступного места сверху/снизу и возвратом фокуса на триггер по `Escape` и `Tab`.
- `UiMeter`: гравюрный манометр с опциональной диагональной штриховкой (`striped`) и выступающими засечками порогов (`markers`).
- `UiStat`: штампованные ячейки (`boxed`) и табличные строки с пунктирной отбивкой (`inline`).
- `UiState`: единые состояния `loading` (`skeletonVariant="lines" | "overview" | "workspace" | "replay"`), `error`, `empty`, `info`.

---

## 5. Инварианты Zero-CLS и доступности (WCAG 2.2 AA)

- В состояниях `:hover`, `:focus-visible`, `:active`, `[aria-selected="true"]`, `[aria-pressed="true"]` запрещено менять `font-weight`, `letter-spacing`, `border-width` и `padding`.
- Все медиа-слоты (4-кадровый коллаж обложки, прямоугольные комикс-портреты `40x48` / `24x28` / `32x38` / `44x54` / `84x106`, колодцы иконок `48x48` / `38x38` / `20x20`, карты `1/1`, графики `820/250` и `760/220`) имеют фиксированные размеры и `aspect-ratio`.
- При переключении игрока или фильтра ранга `.workspace__stack` остается в DOM под мягкой вуалью `[aria-busy="true"]`, сохраняя скролл и фокус `UiSelect`.
- Все текстовые пары и границы контролов соответствуют WCAG 2.2 AA (`>= 4.5:1` для текста, `>= 3.0:1` для границ контролов) в обеих темах.
