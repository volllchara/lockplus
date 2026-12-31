<script setup lang="ts">
import type {
  MatchOverviewSummary,
  MatchRosterPlayer,
  PlayerPerformanceRating,
  PlayerVerdictTag,
} from '~~/shared/types/deadlock'
import { ArrowDown, ArrowUp, ChefHat } from '@lucide/vue'
import { compareBadges } from '~~/shared/analyzer/ranks'
import {
  formatDurationShort,
  formatRoleLabel,
  formatSouls,
  formatSoulsExact,
  formatTeamName,
  formatVerdictLabel,
  gradeToBadgeTone,
  resolvePrimaryVerdict,
  verdictToBadgeTone,
} from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    overview: MatchOverviewSummary
    players: MatchRosterPlayer[]
    embedded?: boolean
  }>(),
  {
    embedded: false,
  },
)

const emit = defineEmits<{
  selectPlayer: [accountId: number]
}>()

const UiPanelComp = resolveComponent('UiPanel')

type ColumnGroupKey = 'rating' | 'combat' | 'economy' | 'objectives'

const activeGroup = ref<string>('rating')
const sortKey = ref<string>('score')
const sortDir = ref<'desc' | 'asc'>('desc')

const groupOptions = computed(() => [
  { value: 'rating', label: 'Рейтинг' },
  { value: 'combat', label: 'Бой и CC' },
  {
    value: 'economy',
    label: props.overview.isBrawlMode ? 'Экономика' : 'Линия и экономика',
  },
  {
    value: 'objectives',
    label: props.overview.isBrawlMode ? 'Таверна' : 'Объективы и таверна',
  },
])

interface ScoreboardRow {
  player: MatchRosterPlayer
  rating: PlayerPerformanceRating
  primaryVerdict: PlayerVerdictTag | null
}

const rows = computed<ScoreboardRow[]>(() => {
  const playerMap = new Map(props.players.map(p => [p.accountId, p]))
  return props.overview.ratings
    .map((rating) => {
      const player = playerMap.get(rating.accountId)
      return player
        ? {
            player,
            rating,
            primaryVerdict: resolvePrimaryVerdict(rating),
          }
        : null
    })
    .filter((x): x is ScoreboardRow => x !== null)
})

interface ColumnDef {
  key: string
  label: string
  getValue: (row: ScoreboardRow) => number
  format: (row: ScoreboardRow) => string
}

const groupColumns = computed<ColumnDef[]>(() => {
  const group = activeGroup.value as ColumnGroupKey
  const isBrawl = props.overview.isBrawlMode

  if (group === 'rating') {
    const cols: ColumnDef[] = []
    if (!isBrawl) {
      cols.push({
        key: 'pillar_laning',
        label: 'Линия',
        getValue: r => r.rating.pillars.laning ?? -1,
        format: r => r.rating.pillars.laning !== null
          ? String(r.rating.pillars.laning)
          : '-',
      })
    }
    cols.push(
      {
        key: 'pillar_economy',
        label: 'Экон.',
        getValue: r => r.rating.pillars.economy ?? 0,
        format: r => String(r.rating.pillars.economy ?? '-'),
      },
      {
        key: 'pillar_combat',
        label: 'Бой',
        getValue: r => r.rating.pillars.combat ?? 0,
        format: r => String(r.rating.pillars.combat ?? '-'),
      },
      {
        key: 'pillar_utility',
        label: 'Утилити',
        getValue: r => r.rating.pillars.utility ?? 0,
        format: r => String(r.rating.pillars.utility ?? '-'),
      },
    )
    if (!isBrawl) {
      cols.push({
        key: 'pillar_objectives',
        label: 'Объекты',
        getValue: r => r.rating.pillars.objectives ?? 0,
        format: r => String(r.rating.pillars.objectives ?? '-'),
      })
    }
    cols.push({
      key: 'pillar_survival',
      label: 'Выжив.',
      getValue: r => r.rating.pillars.survival ?? 0,
      format: r => String(r.rating.pillars.survival ?? '-'),
    })
    return cols
  }

  if (group === 'combat') {
    return [
      {
        key: 'playerDamage',
        label: 'Урон',
        getValue: r => r.rating.metrics.playerDamage,
        format: r => formatSouls(r.rating.metrics.playerDamage),
      },
      {
        key: 'damagePerSoul',
        label: 'Урон/душа',
        getValue: r => r.rating.metrics.damagePerSoul,
        format: r => r.rating.metrics.damagePerSoul.toFixed(2),
      },
      {
        key: 'kp',
        label: 'KP%',
        getValue: r => r.rating.metrics.killParticipationPct,
        format: r => `${r.rating.metrics.killParticipationPct}%`,
      },
      {
        key: 'hardCc',
        label: 'Hard CC',
        getValue: r => r.rating.metrics.hardCcSeconds,
        format: r => `${r.rating.metrics.hardCcSeconds} с`,
      },
      {
        key: 'teammateHealing',
        label: 'Хил/Щиты',
        getValue: r => r.rating.metrics.teammateHealing + r.rating.metrics.playerBarriering,
        format: r => formatSouls(r.rating.metrics.teammateHealing + r.rating.metrics.playerBarriering),
      },
      {
        key: 'healPrevented',
        label: 'Антихил',
        getValue: r => r.rating.metrics.healPrevented,
        format: r => formatSouls(r.rating.metrics.healPrevented),
      },
    ]
  }

  if (group === 'economy') {
    const cols: ColumnDef[] = []
    if (!isBrawl) {
      cols.push({
        key: 'laneDiffAt9m',
        label: 'Линия 9:00',
        getValue: r => r.rating.metrics.laneDiffAt9m ?? -99999,
        format: r => r.rating.metrics.laneDiffAt9m !== null
          ? `${r.rating.metrics.laneDiffAt9m >= 0
            ? '+'
            : ''}${formatSoulsExact(r.rating.metrics.laneDiffAt9m)}`
          : '-',
      })
    }
    cols.push(
      {
        key: 'netWorth',
        label: 'Души',
        getValue: r => r.player.netWorth,
        format: r => formatSouls(r.player.netWorth),
      },
      {
        key: 'soulsPerMin',
        label: 'Душ/мин',
        getValue: r => r.rating.metrics.soulsPerMin,
        format: r => formatSoulsExact(r.rating.metrics.soulsPerMin),
      },
      {
        key: 'unspent',
        label: 'В кармане',
        getValue: r => r.rating.metrics.avgUnspentSouls ?? 0,
        format: r => r.rating.metrics.avgUnspentSouls !== null
          ? formatSoulsExact(r.rating.metrics.avgUnspentSouls)
          : '-',
      },
      {
        key: 'buffs',
        label: 'Статуи',
        getValue: r => r.rating.metrics.permanentBuffsCount,
        format: r => String(r.rating.metrics.permanentBuffsCount),
      },
    )
    return cols
  }

  const objCols: ColumnDef[] = []
  if (!isBrawl) {
    objCols.push(
      {
        key: 'bossDamage',
        label: 'Урон по боссам',
        getValue: r => r.rating.metrics.bossDamage,
        format: r => formatSouls(r.rating.metrics.bossDamage),
      },
      {
        key: 'preObjDeaths',
        label: 'См. перед об.',
        getValue: r => r.rating.metrics.deathsBeforeEnemyObjective,
        format: r => String(r.rating.metrics.deathsBeforeEnemyObjective),
      },
    )
  }
  objCols.push(
    {
      key: 'deadTimeShare',
      label: 'Таверна %',
      getValue: r => r.rating.metrics.deadTimeSharePct,
      format: r => `${r.rating.metrics.deadTimeSharePct}%`,
    },
    {
      key: 'deadTimeS',
      label: 'В таверне',
      getValue: r => r.rating.metrics.deadTimeS,
      format: r => formatDurationShort(r.rating.metrics.deadTimeS),
    },
    {
      key: 'lateDeaths',
      label: 'См. >20м',
      getValue: r => r.rating.metrics.lateDeaths,
      format: r => String(r.rating.metrics.lateDeaths),
    },
    {
      key: 'goldDeathLoss',
      label: 'Потери душ',
      getValue: r => r.rating.metrics.goldDeathLoss,
      format: r => formatSoulsExact(r.rating.metrics.goldDeathLoss),
    },
  )
  return objCols
})

const hasAnyRank = computed(() => rows.value.some(r => Boolean(r.player.rank)))

function formatPlayerRankTooltip(player: MatchRosterPlayer): string {
  if (!player.rank)
    return ''
  return player.rankSource === 'current'
    ? `Текущий ранг игрока: ${player.rank.label}`
    : `Ранг в матче: ${player.rank.label}`
}

const sortedRows = computed(() => {
  const key = sortKey.value
  const dir = sortDir.value === 'desc'
    ? -1
    : 1
  const col = groupColumns.value.find(c => c.key === key)

  return [...rows.value].sort((a, b) => {
    if (key === 'rank')
      return compareBadges(a.player.rank?.badge, b.player.rank?.badge) * dir

    let va = a.rating.score
    let vb = b.rating.score
    if (key === 'kda') {
      va = (a.player.kills + a.player.assists) / Math.max(1, a.player.deaths)
      vb = (b.player.kills + b.player.assists) / Math.max(1, b.player.deaths)
    }
    else if (col) {
      va = col.getValue(a)
      vb = col.getValue(b)
    }
    return (va - vb) * dir
  })
})

watch(activeGroup, () => {
  if (sortKey.value === 'score' || sortKey.value === 'kda' || sortKey.value === 'rank')
    return
  if (!groupColumns.value.some(c => c.key === sortKey.value)) {
    sortKey.value = 'score'
    sortDir.value = 'desc'
  }
})

function toggleSort(key: string) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'desc'
      ? 'asc'
      : 'desc'
    return
  }
  sortKey.value = key
  sortDir.value = 'desc'
}

function ariaSortFor(key: string): 'ascending' | 'descending' | 'none' {
  if (sortKey.value !== key)
    return 'none'
  return sortDir.value === 'asc'
    ? 'ascending'
    : 'descending'
}
</script>

<template>
  <component
    :is="embedded ? 'div' : UiPanelComp"
    :class="embedded ? 'scoreboard-embedded' : undefined"
    v-bind="embedded ? {} : { title: 'Статистика игроков', caption: 'СТАТИСТИКА', headingId: 'match-scoreboard-heading' }"
  >
    <template v-if="!embedded" #actions>
      <UiSegmented
        v-model="activeGroup"
        :options="groupOptions"
        legend="Группы колонок таблицы игроков"
        size="sm"
      />
    </template>

    <div v-if="embedded" class="scoreboard-embedded__toolbar">
      <UiSegmented
        v-model="activeGroup"
        :options="groupOptions"
        legend="Группы колонок таблицы игроков"
        size="sm"
      />
    </div>

    <div
      class="scoreboard-wrap"
      role="region"
      aria-label="Таблица показателей всех игроков"
      tabindex="0"
    >
      <table class="scoreboard-table">
        <thead>
          <tr>
            <th scope="col" class="scoreboard-table__th scoreboard-table__th--hero">
              Герой и фракция
            </th>
            <th v-if="hasAnyRank" scope="col" class="scoreboard-table__th" :aria-sort="ariaSortFor('rank')">
              <button type="button" class="scoreboard-sort" @click="toggleSort('rank')">
                Ранг
                <ArrowDown v-if="sortKey === 'rank' && sortDir === 'desc'" :size="12" aria-hidden="true" />
                <ArrowUp v-else-if="sortKey === 'rank' && sortDir === 'asc'" :size="12" aria-hidden="true" />
              </button>
            </th>
            <th scope="col" class="scoreboard-table__th" :aria-sort="ariaSortFor('score')">
              <button type="button" class="scoreboard-sort" @click="toggleSort('score')">
                Оценка
                <ArrowDown v-if="sortKey === 'score' && sortDir === 'desc'" :size="12" aria-hidden="true" />
                <ArrowUp v-else-if="sortKey === 'score' && sortDir === 'asc'" :size="12" aria-hidden="true" />
              </button>
            </th>
            <th scope="col" class="scoreboard-table__th" :aria-sort="ariaSortFor('kda')">
              <button type="button" class="scoreboard-sort" @click="toggleSort('kda')">
                K / D / A
                <ArrowDown v-if="sortKey === 'kda' && sortDir === 'desc'" :size="12" aria-hidden="true" />
                <ArrowUp v-else-if="sortKey === 'kda' && sortDir === 'asc'" :size="12" aria-hidden="true" />
              </button>
            </th>
            <th
              v-for="col in groupColumns"
              :key="col.key"
              scope="col"
              class="scoreboard-table__th scoreboard-table__th--num"
              :aria-sort="ariaSortFor(col.key)"
            >
              <button type="button" class="scoreboard-sort scoreboard-sort--right" @click="toggleSort(col.key)">
                {{ col.label }}
                <ArrowDown v-if="sortKey === col.key && sortDir === 'desc'" :size="12" aria-hidden="true" />
                <ArrowUp v-else-if="sortKey === col.key && sortDir === 'asc'" :size="12" aria-hidden="true" />
              </button>
            </th>
          </tr>
        </thead>

        <tbody>
          <tr
            v-for="row in sortedRows"
            :key="row.player.accountId"
            class="scoreboard-row"
            :class="[
              row.player.team === 0 ? 'scoreboard-row--amber' : 'scoreboard-row--sapphire',
              { 'scoreboard-row--ruiner': row.rating.isRuiner },
            ]"
          >
            <td class="scoreboard-cell scoreboard-cell--hero">
              <button
                type="button"
                class="scoreboard-hero-btn"
                @click="emit('selectPlayer', row.player.accountId)"
              >
                <span class="scoreboard-hero-btn__portrait">
                  <img
                    v-if="row.player.hero.cardImage || row.player.hero.smallImage"
                    :src="row.player.hero.cardImage || row.player.hero.smallImage"
                    alt=""
                    aria-hidden="true"
                    width="32"
                    height="38"
                    loading="lazy"
                  >
                </span>
                <span class="scoreboard-hero-btn__info">
                  <span
                    class="scoreboard-hero-btn__name"
                    :title="row.player.hero.name"
                  >
                    {{ row.player.hero.name }}
                  </span>
                  <span
                    class="scoreboard-hero-btn__sub"
                    :title="`${row.player.personaName} · ${formatTeamName(row.player.team)}`"
                  >
                    {{ row.player.personaName }} · {{ formatTeamName(row.player.team) }}
                  </span>
                </span>
              </button>
            </td>

            <td v-if="hasAnyRank" class="scoreboard-cell scoreboard-cell--rank">
              <RankBadge
                v-if="row.player.rank"
                :rank="row.player.rank"
                size="xs"
                variant="inline"
                :title="formatPlayerRankTooltip(row.player)"
              />
              <span v-else class="scoreboard-cell__empty">-</span>
            </td>

            <td class="scoreboard-cell scoreboard-cell--grade">
              <div class="scoreboard-grade-cell">
                <UiPopover
                  :label="`Детали оценки ${row.player.hero.name}`"
                  trigger-variant="auto"
                  align="left"
                  wide
                >
                  <template #trigger>
                    <UiBadge
                      class="scoreboard-grade-badge"
                      variant="stamp"
                      :tone="gradeToBadgeTone(row.rating.grade)"
                      size="sm"
                    >
                      {{ row.rating.grade }}
                    </UiBadge>
                  </template>
                  <div class="scoreboard-popover">
                    <p class="scoreboard-popover__meta">
                      {{ formatRoleLabel(row.rating.roleProfile) }} · {{ row.rating.teamMedianDelta >= 0 ? '+' : '' }}{{ row.rating.teamMedianDelta }} от медианы команды
                    </p>
                    <ul v-if="row.rating.ruinReasons.length > 0" class="scoreboard-popover__ruin">
                      <li v-for="reason in row.rating.ruinReasons" :key="reason">
                        {{ reason }}
                      </li>
                    </ul>
                    <ul v-else-if="row.rating.factors.length > 0" class="scoreboard-popover__factors">
                      <li v-for="f in row.rating.factors.slice(0, 4)" :key="`${f.pillar}-${f.label}`">
                        <strong>{{ f.label }}:</strong> {{ f.detail }}
                      </li>
                    </ul>
                  </div>
                </UiPopover>

                <UiBadge
                  v-if="row.primaryVerdict"
                  variant="stamp"
                  :tone="verdictToBadgeTone(row.primaryVerdict)"
                  size="sm"
                >
                  {{ formatVerdictLabel(row.primaryVerdict, row.rating.abandonMatchTimeS) }}
                </UiBadge>
                <UiBadge
                  v-if="row.rating.offMetaFlair?.kind === 'chef'"
                  variant="tag"
                  tone="neutral"
                  size="sm"
                  :title="row.rating.offMetaFlair.detail"
                >
                  <ChefHat :size="12" :stroke-width="2" aria-hidden="true" />
                  {{ row.rating.offMetaFlair.label }}
                </UiBadge>
              </div>
            </td>

            <td class="scoreboard-cell scoreboard-cell--mono">
              {{ row.player.kills }} / {{ row.player.deaths }} / {{ row.player.assists }}
            </td>

            <td
              v-for="col in groupColumns"
              :key="col.key"
              class="scoreboard-cell scoreboard-cell--mono scoreboard-cell--num"
            >
              {{ col.format(row) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </component>
</template>

<style lang="scss" scoped>
.scoreboard-embedded {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);

  &__toolbar {
    display: flex;
    justify-content: flex-end;
  }
}

.scoreboard-wrap {
  width: 100%;
  overflow-x: auto;
  padding: 2px 6px 6px 2px;

  @include focus-ring;
}

.scoreboard-table {
  width: 100%;
  min-width: 700px;
  border-collapse: collapse;
  background: var(--color-bg-inset);
  border: var(--border-ink);
  box-shadow: var(--shadow-ink-xs);

  &__th {
    padding: var(--space-xs) var(--space-sm);
    text-align: left;
    border-bottom: 1px solid var(--color-border-subtle);
    background: var(--color-bg-surface);
    white-space: nowrap;

    &--hero {
      @include eyebrow-label;

      min-width: 210px;
    }

    &--num {
      text-align: right;
    }
  }
}

.scoreboard-sort {
  @include eyebrow-label;

  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);
  padding: var(--space-3xs) 0;
  background: transparent;
  border: 0;
  border-radius: var(--radius-xs);
  color: var(--color-text-muted);
  transition: color var(--transition-fast);

  @include focus-ring;

  &:hover {
    color: var(--color-text-primary);
  }

  &--right {
    justify-content: flex-end;
    margin-left: auto;
  }
}

.scoreboard-row {
  border-bottom: 1px dashed var(--color-border-subtle);
  transition: background-color var(--transition-fast);

  &:last-child {
    border-bottom: 0;
  }

  &:hover {
    background: var(--color-bg-hover);
  }

  &--amber td:first-child {
    border-left: 3px solid var(--color-team-amber);
  }

  &--sapphire td:first-child {
    border-left: 3px solid var(--color-team-sapphire);
  }

  &--ruiner td:last-child {
    border-right: 3px solid var(--color-status-danger);
  }
}

.scoreboard-cell {
  padding: var(--space-xs) var(--space-sm);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  white-space: nowrap;

  &--mono {
    @include tabular-nums;
  }

  &--num {
    text-align: right;
  }

  &__empty {
    color: var(--color-text-muted);
  }
}

.scoreboard-hero-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  max-width: 250px;
  padding: var(--space-3xs);
  margin: calc(var(--space-3xs) * -1);
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--radius-xs);

  @include focus-ring;

  &:hover .scoreboard-hero-btn__name {
    color: var(--color-brass-text);
  }

  &__portrait {
    display: block;
    width: 32px;
    height: 38px;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);
    overflow: hidden;
    flex-shrink: 0;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 12%;
    }
  }

  &__info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  &__name {
    @include type-card-title;

    transition: color var(--transition-fast);

    @include truncate;
  }

  &__sub {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);

    @include truncate;
  }
}

.scoreboard-grade-cell {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
}

.scoreboard-grade-badge {
  min-width: 36px;
  padding-inline: var(--space-2xs);
}

.scoreboard-popover {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  white-space: normal;

  &__meta {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
    padding-bottom: var(--space-2xs);
    border-bottom: 1px dashed var(--color-border-default);
  }

  &__ruin {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    color: var(--color-danger-text);
    padding-left: var(--space-md);
    list-style: disc;
  }

  &__factors {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    font-size: var(--text-2xs);

    strong {
      color: var(--color-text-primary);
    }
  }
}
</style>
