# LOCK+ Design System Guide ("Cursed Apple Occult Noir")

Единое руководство по визуальному языку, дизайн-токенам, типографике, отступам и компонентам UI Kit (`app/components/ui/`).

---

## 1. Архитектура стилей (ITCSS + Cascade Layers)

Глобальные стили собираются в `app/assets/scss/main.scss` в строгом порядке:

1. **Settings**: статический `public/fonts/fonts.css` (локальные WOFF2 с полной кириллицей и латиницей, вне Vite HMR, чтобы гидратация не пересоздавала `@font-face`) и `_tokens.scss` (CSS custom properties в `:root`).
2. **Cascade Layers**: `@layer reset, base, objects;` (`_reset.scss` -> `_base.scss` -> `_objects.scss`).
3. **Components**: неслоистые `<style lang="scss" scoped>` в `.vue` файлах (всегда имеют приоритет выше `@layer`).
4. **Utilities**: `_utilities.scss` (`.sr-only`, `.u-sr-only`, `.skip-link`, `prefers-reduced-motion`) - единственный файл, где разрешён `!important`.

Инструменты (`_breakpoints.scss`, `_mixins.scss`) авто-инжектятся через `vite.css.preprocessorOptions.scss.additionalData` и не должны генерировать сырой CSS.

---

## 2. Цвета и поверхности

Все цвета задаются только через семантические переменные из `app/assets/scss/_tokens.scss`. Запрещено хардкодить `#hex` или `rgb()/rgba()` в компонентах.

### Поверхности (от самой глубокой к приподнятой)

| Токен | Назначение |
| --- | --- |
| `--color-bg-inset` | Вложенные поля, инпуты, треки прогресс-баров, графики, мини-тайлы (`UiStat --boxed`) |
| `--color-bg-canvas` | Основной фон страницы (`html`, `body`) |
| `--color-bg-surface` | Карточки верхнего уровня (`UiPanel`, `UiState`, `HeroDossier`) |
| `--color-bg-elevated` | Интерактивные карточки внутри панелей (`ItemCard`, `UiButton --secondary`, выпадающие списки) |
| `--color-bg-hover` | Состояние `:hover` для `elevated` элементов |

### Границы и акценты

- `--color-border-subtle` (10%): разделители внутри карточек и базовые рамки.
- `--color-border-default` (18%): рамки контролов (`UiInput`, `UiSelect`, `UiButton --secondary`) и разделители секций.
- `--color-border-strong` (32%): hover-рамки контролов и рамки поповеров/меню.
- `--color-border-brass`: латунный акцент для выбранных/приоритетных поверхностей.

### Категории Deadlock и статусы

- **Weapon / Primary Accent / Warn**: `--color-weapon`, `--color-weapon-light`, `--color-weapon-deep`, `--color-weapon-soft`, `--color-weapon-border`.
- **Vitality / Good**: `--color-vitality`, `--color-vitality-light`, `--color-vitality-deep`, `--color-vitality-soft`, `--color-vitality-border`.
- **Spirit**: `--color-spirit`, `--color-spirit-light`, `--color-spirit-deep`, `--color-spirit-soft`, `--color-spirit-border`.
- **Souls / Optimal**: `--color-soul`, `--color-soul-soft`, `--color-soul-border`.
- **Danger**: `--color-status-danger`, `--color-status-danger-light`, `--color-status-danger-soft`, `--color-status-danger-border`.
- **Factions**: `--color-team-amber*` (The Amber Hand), `--color-team-sapphire*` (The Sapphire Flame).
- **Бренд `LOCK+`**: знак `+` всегда окрашен в `--color-weapon` во всех контекстах (веб и PDF).

---

## 3. Типографика

### Семейства шрифтов

- `--font-display` (`Oswald`, 600-700, Cyrillic + Latin): заголовки страниц, панелей, вкладок, крупные KPI-счётчики, бренд `LOCK+`. Всегда с `text-transform: uppercase` и `letter-spacing: 0.04em-0.08em`.
- `--font-sans` (`IBM Plex Sans`, 400-700, Cyrillic + Latin): основной UI-текст, подписи, описания.
- `--font-mono` (`IBM Plex Mono`, 500-600, Cyrillic + Latin): табличные числа, KPI, ID матча, K/D/A, тайминги через `@include tabular-nums`.

### Шкала размеров (минимальный порог - 12px)

| Токен | Размер | Применение |
| --- | --- | --- |
| `--text-2xs` | `0.75rem` (12px) | Eyebrow-лейблы, подписи `UiStat`, бейджи `sm`, метаданные графиков |
| `--text-xs` | `0.8125rem` (13px) | Вторичный текст, инсайты, описание карточек, `UiSelect` |
| `--text-sm` | `0.875rem` (14px) | Основной текст, названия предметов, кнопки `md`/`lg` |
| `--text-base` | `1rem` (16px) | Крупные контролы, вкладки, заголовки команд |
| `--text-lg` | `1.125rem` (18px) | Заголовки панелей (`UiPanel`) |
| `--text-xl` | `1.375rem` (22px) | Заголовок матча, бренд, числовые KPI |
| `--text-2xl` | `clamp(1.5rem, 2.2vw, 2rem)` | Имя героя и процент эффективности в `HeroDossier` |
| `--text-hero` | `clamp(2.25rem, 4.4vw, 3.35rem)` | Главный заголовок на `/` |

**Правила типографики**:
- Запрещены размеры меньше `--text-2xs` (12px) в UI-компонентах.
- Запрещено применять `text-box-trim` / `text-box-edge: cap alphabetic` на элементах со строчными буквами или `overflow: hidden` (срезает выносные элементы `y`, `p`, `g`, `у`, `д`, `р`).
- В числах используется русский разделитель тысяч (пробел: `4 800`, не `4,800`), пробел перед единицами измерения (`3.5 с`, `12 мин`, `1 200 душ/мин`), корректные склонения через `pluralizeRu`.

---

## 4. Шкала отступов, радиусы и контролы

### Отступы (запрещено использовать сырые `px` для `gap`/`padding`/`margin`)

| Токен | Значение | Применение |
| --- | --- | --- |
| `--space-3xs` | `0.125rem` (2px) | Микро-зазоры (стек заголовка + подзаголовка, сетка фриза) |
| `--space-2xs` | `0.25rem` (4px) | Тесные пары (иконка + текст, бейджи, отступ label -> control) |
| `--space-xs` | `0.5rem` (8px) | Стандартный gap внутри карточек, между кнопками/тайлами |
| `--space-sm` | `0.75rem` (12px) | Внутренний padding компактных карточек и `UiStat --boxed`, gap в сетках |
| `--space-md` | `1rem` (16px) | Базовый padding панелей, gap между блоками в колонке |
| `--space-lg` | `1.5rem` (24px) | Крупный padding панелей на десктопе, gap между секциями страницы |
| `--space-xl` | `2rem` (32px) | Горизонтальный padding контейнера, padding hero-блока |
| `--space-2xl` | `3rem` (48px) | Внешний акцентный padding hero-терминала |

### Радиусы (Art Deco geometry)

- `--radius-xs` (`2px`): мелкие элементы внутри карточек (бейджи, чипы, мини-тайлы `UiStat`, полосы `UiMeter`, портреты).
- `--radius-sm` (`3px`): интерактивные контролы (`UiButton`, `UiInput`, `UiSelect`, `UiSegmented`), всплывающие меню/поповеры, карточки предметов.
- `--radius-md` (`4px`): контейнеры верхнего уровня (`UiPanel`, `UiState`, `HeroDossier`).
- `--radius-pill` (`999px`): круглые пилюли (при явном `pill`).

### Высоты контролов (`box-sizing: border-box`)

- `--control-sm`: `32px`
- `--control-md`: `38px`
- `--control-lg`: `44px`

Все контролы одного размера (`UiInput`, `UiButton`, `UiSelect`, `UiSegmented`) MUST иметь строго одинаковую итоговую внешнюю высоту (включая border).

### Z-index

- `--z-sticky: 20` - липкий сайдбар (`HeroDossier` + `MatchRoster`).
- `--z-popover: 50` - выпадающие списки `UiSelect` и `UiPopover`.
- `--z-skip: 100` - `.skip-link`.

---

## 5. Адаптивность и Container Queries

- Внешняя сетка страницы (`.container`, `.workspace`) адаптируется через viewport breakpoints (`bp-sm: 640px`, `bp-md: 820px`, `bp-lg: 1080px`).
- Внутренние сетки внутри `.workspace__main` и карточек (`CoachingOverview`, `ThreatProfileCard`, `InvestmentComparison`, `BuildComparison`) MUST использовать **CSS Container Queries (`@container`)**, так как при `1080px` появление `300px` сайдбара резко сужает основную колонку.
- Левая колонка (`.workspace__rail`) использует стандартный `position: sticky; top: var(--space-md);` начиная с `bp-lg`, без внутреннего скроллбара.

---

## 6. UI Kit примитивы (`app/components/ui/`)

Доменные компоненты обязаны переиспользовать `Ui*` примитивы:

- `UiButton`: варианты `primary`, `secondary`, `ghost`; размеры `sm`, `md`, `lg`; пропсы `loading` (встроенный спиннер + `disabled` + `aria-busy`), `block`, `to`.
- `UiInput`: размеры `md`, `lg`; пропсы `label`, `hideLabel`, `error`, `disabled`, `tabular`; итоговая высота `.ui-input__wrap` строго равна `--control-*`.
- `UiSelect`: кастомный доступный Listbox (`role="listbox"` / `role="option"`, клавиатурная навигация, закрытие по `Escape` и клику вне) в тёмной теме.
- `UiSegmented`: режимы `segmented` (переключатель вида) и `tabs` (WAI-ARIA `tablist` с клавиатурной навигацией).
- `UiBadge`: тона `neutral`, `accent`, `good`, `warn`, `danger`, `weapon`, `vitality`, `spirit`, `soul`; размеры `sm`, `md`.
- `UiPanel`: контейнеры `framed` / `ruled`, тона `default`, `accent`, `danger`, `soul`, отступы `none`/`sm`/`md`/`lg`.
- `UiStat`: KPI-метрики (`stack` / `inline`, `boxed`); при достаточной ширине ячейки подписи не обрезаются, при узкой ширине обязателен нативный `title`.
- `UiMeter`: прогресс-бар или мульти-сегментная шкала с опциональными маркерами порогов.
- `UiPopover`: диалоговая подсказка с автоматическим выбором направления открытия (вверх/вниз) относительно доступного места в окне.
- `UiState`: единые состояния `loading` (скелетон), `error` (`role="alert"`), `empty`, `info`.

---

## 7. Паттерны загрузки и стабильности (Zero CLS)

- Глобальный `<NuxtLoadingIndicator />` в `app/app.vue` для всех переходов между маршрутами.
- Отправка формы (`MatchSearchForm`) переводит кнопку в `loading` и блокирует повторную отправку.
- Переход на страницу матча не блокирует UI на клиенте - сразу рендерится экран матча со скелетоном `UiState kind="loading"`.
- При переключении героя или фильтра ранга `HeroDossier` и `UiSelect` остаются в DOM (приглушаются через состояние загрузки) - фокус не теряется и левая колонка не прыгает.
- Интерактивные шапки графиков (`EconomyCurveChart`) имеют фиксированное число строк, чтобы наведение не вызывало скачков высоты страницы.
