<script setup lang="ts">
import type { MatchRosterPlayer, PlayerPerformanceRating, PlayerRatingPillarKey } from '~~/shared/types/deadlock'
import { ChefHat, ChevronDown, ChevronUp, Loader2, Users } from '@lucide/vue'
import {
  formatPillarLabel,
  formatRoleLabel,
  formatSouls,
  formatTeamName,
  formatVerdictLabel,
  gradeToBadgeTone,
  resolvePrimaryVerdict,
  verdictToBadgeTone,
} from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    players: MatchRosterPlayer[]
    winningTeam: 0 | 1
    selectedAccountId: number | null
    ratings?: PlayerPerformanceRating[]
    loadingAccountId?: number | null
    compact?: boolean
  }>(),
  {
    ratings: () => [],
    loadingAccountId: null,
    compact: false,
  },
)

const emit = defineEmits<{
  select: [accountId: number]
}>()

const isExpanded = ref(!props.compact && props.selectedAccountId === null)

watch(
  () => [props.selectedAccountId, props.compact] as const,
  ([next, isCompact], [prev]) => {
    if (isCompact) {
      isExpanded.value = false
      return
    }
    if (next === null)
      isExpanded.value = true
    else if (prev === null)
      isExpanded.value = false
  },
)

const ratingByAccount = computed(() => {
  const map = new Map<number, PlayerPerformanceRating>()
  for (const r of props.ratings)
    map.set(r.accountId, r)
  return map
})

const pillarKeys: PlayerRatingPillarKey[] = [
  'laning',
  'economy',
  'combat',
  'utility',
  'objectives',
  'survival',
]

function getActivePillars(rating: PlayerPerformanceRating) {
  return pillarKeys
    .filter(k => rating.pillars[k] !== null)
    .map(k => ({
      key: k,
      label: formatPillarLabel(k),
      score: rating.pillars[k]!,
    }))
}

function buildTeamEntries(teamId: 0 | 1) {
  return props.players
    .filter(p => p.team === teamId)
    .map((player) => {
      const rating = ratingByAccount.value.get(player.accountId)
      return {
        player,
        rating,
        verdict: resolvePrimaryVerdict(rating),
        gradeTone: rating
          ? gradeToBadgeTone(rating.grade)
          : null,
        pillars: rating
          ? getActivePillars(rating)
          : [],
      }
    })
    .sort((a, b) => (b.rating?.score ?? b.player.netWorth) - (a.rating?.score ?? a.player.netWorth))
}

const teams = computed(() => [
  {
    id: 0 as const,
    name: formatTeamName(0),
    mod: 'amber' as const,
    entries: buildTeamEntries(0),
  },
  {
    id: 1 as const,
    name: formatTeamName(1),
    mod: 'sapphire' as const,
    entries: buildTeamEntries(1),
  },
])

function handleSelect(accountId: number) {
  emit('select', accountId)
  if (!props.compact)
    isExpanded.value = false
}
</script>

<template>
  <section class="match-roster" aria-labelledby="match-roster-heading">
    <!-- Compact quick-switcher (used in rail or collapsed state) -->
    <div v-if="compact || (selectedAccountId !== null && !isExpanded)" class="match-roster-bar">
      <div class="match-roster-bar__head">
        <span id="match-roster-heading" class="match-roster-bar__label">
          <Users :size="13" :stroke-width="2" aria-hidden="true" />
          Герои матча
        </span>
        <UiButton
          v-if="!compact"
          variant="ghost"
          size="sm"
          :aria-expanded="isExpanded"
          @click="isExpanded = true"
        >
          <span>Состав</span>
          <ChevronDown :size="14" :stroke-width="2" aria-hidden="true" />
        </UiButton>
      </div>

      <div class="match-roster-bar__teams">
        <div
          v-for="team in teams"
          :key="team.id"
          class="match-roster-bar__faction"
          :class="`match-roster-bar__faction--${team.mod}`"
        >
          <p class="match-roster-bar__faction-name">
            <TeamLogo :team="team.id" size="xs" />
          </p>
          <ul class="match-roster-bar__list" :aria-label="team.name">
            <li v-for="entry in team.entries" :key="entry.player.accountId">
              <button
                type="button"
                class="match-roster-pill"
                :class="{ 'match-roster-pill--selected': selectedAccountId === entry.player.accountId }"
                :aria-pressed="selectedAccountId === entry.player.accountId"
                :title="`${entry.player.hero.name} (${entry.player.personaName}) · ${entry.player.kills}/${entry.player.deaths}/${entry.player.assists}${entry.rating ? ` · ${entry.rating.grade} (${entry.rating.score})` : ''}`"
                @click="handleSelect(entry.player.accountId)"
              >
                <img
                  v-if="entry.player.hero.smallImage || entry.player.hero.cardImage"
                  class="match-roster-pill__img"
                  :style="entry.player.hero.accentColor ? { '--hero-accent': entry.player.hero.accentColor } : undefined"
                  :src="entry.player.hero.smallImage || entry.player.hero.cardImage"
                  alt=""
                  aria-hidden="true"
                  width="24"
                  height="24"
                >
                <span class="match-roster-pill__name">{{ entry.player.hero.name }}</span>
                <span
                  v-if="entry.rating && entry.gradeTone"
                  class="match-roster-pill__grade"
                  :class="`match-roster-pill__grade--${entry.gradeTone}`"
                >
                  {{ entry.rating.grade }}
                </span>
                <Loader2
                  v-if="loadingAccountId === entry.player.accountId"
                  class="match-roster-pill__spinner"
                  :size="12"
                  :stroke-width="2.2"
                  aria-hidden="true"
                />
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- Full 2-faction dossier roster -->
    <template v-else>
      <header class="match-roster__header">
        <h2 id="match-roster-heading" class="match-roster__title">
          {{ selectedAccountId === null ? 'Состав и оценки матча' : 'Состав матча' }}
        </h2>
        <UiButton
          v-if="selectedAccountId !== null"
          variant="ghost"
          size="sm"
          :aria-expanded="isExpanded"
          @click="isExpanded = false"
        >
          <span>Свернуть</span>
          <ChevronUp :size="14" :stroke-width="2" aria-hidden="true" />
        </UiButton>
      </header>

      <div class="match-roster__teams">
        <section
          v-for="team in teams"
          :key="team.id"
          class="match-roster-team"
          :class="`match-roster-team--${team.mod}`"
          :aria-labelledby="`team-${team.mod}-heading`"
        >
          <header class="match-roster-team__header">
            <h3 :id="`team-${team.mod}-heading`" class="match-roster-team__name">
              <TeamLogo :team="team.id" size="md" decorative />
              <span class="sr-only">{{ team.name }}</span>
            </h3>
            <UiBadge :tone="winningTeam === team.id ? 'good' : 'neutral'">
              {{ winningTeam === team.id ? 'Победа' : 'Поражение' }}
            </UiBadge>
          </header>

          <ul class="match-roster-team__list">
            <li
              v-for="entry in team.entries"
              :key="entry.player.accountId"
              class="match-roster-row"
              :class="{
                'match-roster-row--selected': selectedAccountId === entry.player.accountId,
                'match-roster-row--ruiner': entry.rating?.isRuiner,
              }"
            >
              <button
                type="button"
                class="match-roster-player"
                :aria-pressed="selectedAccountId === entry.player.accountId"
                @click="handleSelect(entry.player.accountId)"
              >
                <span
                  class="match-roster-player__portrait"
                  :style="entry.player.hero.accentColor ? { '--hero-accent': entry.player.hero.accentColor } : undefined"
                >
                  <img
                    v-if="entry.player.hero.smallImage || entry.player.hero.cardImage"
                    :src="entry.player.hero.smallImage || entry.player.hero.cardImage"
                    alt=""
                    aria-hidden="true"
                    width="40"
                    height="40"
                    loading="lazy"
                  >
                  <span v-else class="match-roster-player__fallback" aria-hidden="true">
                    {{ entry.player.hero.name.slice(0, 2) }}
                  </span>
                </span>

                <span class="match-roster-player__identity">
                  <span class="match-roster-player__hero-row">
                    <span class="match-roster-player__hero">{{ entry.player.hero.name }}</span>
                    <UiBadge
                      v-if="entry.verdict"
                      :tone="verdictToBadgeTone(entry.verdict)"
                      size="sm"
                      :title="entry.verdict === 'svp' ? 'SVP - лучший игрок проигравшей команды' : undefined"
                    >
                      {{ formatVerdictLabel(entry.verdict, entry.rating?.abandonMatchTimeS) }}
                    </UiBadge>
                    <UiBadge
                      v-if="entry.rating?.offMetaFlair?.kind === 'chef'"
                      :tone="entry.player.team === 0 ? 'warn' : 'spirit'"
                      size="sm"
                      :title="entry.rating.offMetaFlair.detail"
                    >
                      <ChefHat :size="12" :stroke-width="2" aria-hidden="true" />
                      {{ entry.rating.offMetaFlair.label }}
                    </UiBadge>
                    <UiBadge
                      v-if="selectedAccountId === entry.player.accountId"
                      tone="soul"
                    >
                      {{ loadingAccountId === entry.player.accountId ? 'Анализ...' : 'Выбран' }}
                    </UiBadge>
                  </span>
                  <span class="match-roster-player__persona">{{ entry.player.personaName }}</span>
                  <span
                    v-if="entry.rating?.isRuiner && entry.rating.ruinReasons[0]"
                    class="match-roster-player__ruin-note"
                  >
                    Просадка: {{ entry.rating.ruinReasons[0] }}
                  </span>
                </span>

                <span class="match-roster-player__stats">
                  <span class="match-roster-player__stat">
                    <span class="sr-only">
                      K/D/A
                    </span>
                    <span class="match-roster-player__kda">
                      {{ entry.player.kills }} / {{ entry.player.deaths }} / {{ entry.player.assists }}
                    </span>
                  </span>
                  <span class="match-roster-player__stat">
                    <span class="sr-only">
                      Души
                    </span>
                    <span class="match-roster-player__souls">
                      <SoulIcon :size="12" />
                      {{ formatSouls(entry.player.netWorth) }}
                    </span>
                  </span>
                </span>
              </button>

              <!-- Sibling interactive popover (never nested inside <button>) -->
              <div
                v-if="entry.rating && entry.gradeTone"
                class="match-roster-row__rating"
              >
                <UiPopover
                  :label="`Расшифровка оценки ${entry.player.hero.name}: ${entry.rating.grade}`"
                  trigger-variant="auto"
                  align="right"
                  wide
                >
                  <template #trigger>
                    <UiBadge
                      class="match-roster-grade-badge"
                      :tone="entry.gradeTone"
                      size="md"
                    >
                      <span class="match-roster-grade">{{ entry.rating.grade }}</span>
                    </UiBadge>
                  </template>

                  <div class="rating-popover">
                    <header class="rating-popover__head">
                      <strong>{{ entry.player.hero.name }}</strong>
                      <span>{{ formatRoleLabel(entry.rating.roleProfile) }}</span>
                    </header>

                    <ul class="rating-popover__pillars">
                      <li
                        v-for="p in entry.pillars"
                        :key="p.key"
                        class="rating-popover__pillar"
                      >
                        <span>{{ p.label }}</span>
                        <strong>{{ p.score }}</strong>
                      </li>
                    </ul>

                    <div
                      v-if="entry.rating.ruinReasons.length > 0"
                      class="rating-popover__ruin"
                    >
                      <p class="rating-popover__ruin-title">
                        Ключевые просадки:
                      </p>
                      <ul class="rating-popover__ruin-list">
                        <li v-for="reason in entry.rating.ruinReasons" :key="reason">
                          {{ reason }}
                        </li>
                      </ul>
                    </div>

                    <ul
                      v-else-if="entry.rating.factors.length > 0"
                      class="rating-popover__factors"
                    >
                      <li
                        v-for="factor in entry.rating.factors.slice(0, 4)"
                        :key="`${factor.pillar}-${factor.label}`"
                        class="rating-popover__factor"
                        :class="factor.direction === 'positive' ? 'rating-popover__factor--pos' : 'rating-popover__factor--neg'"
                      >
                        <span>{{ factor.label }}:</span> {{ factor.detail }}
                      </li>
                    </ul>
                  </div>
                </UiPopover>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </section>
</template>

<style lang="scss" scoped>
.match-roster {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);
  }

  &__teams {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-md);

    @include bp-md {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
}

.match-roster-bar {
  @include dossier-surface;

  padding: var(--space-sm);
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__label {
    @include eyebrow-label;

    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
  }

  &__teams {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  &__faction {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding-left: var(--space-xs);
    border-left: 2px solid var(--color-border-default);

    &--amber {
      border-left-color: var(--color-team-amber);
    }

    &--sapphire {
      border-left-color: var(--color-team-sapphire);
    }
  }

  &__faction-name {
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-text-muted);
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2xs);
  }
}

.match-roster-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 30px;
  padding: var(--space-3xs) var(--space-xs) var(--space-3xs) var(--space-2xs);
  font-size: var(--text-2xs);
  font-weight: 500;
  color: var(--color-text-secondary);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);

  @include focus-ring;

  &:hover {
    color: var(--color-text-primary);
    background: var(--color-bg-hover);
    border-color: var(--color-border-default);
  }

  &--selected {
    color: var(--color-text-primary);
    background: var(--color-soul-soft);
    border-color: var(--color-soul-border);
    font-weight: 600;
  }

  &__img {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    object-fit: cover;
    object-position: center top;
    border: 2px solid color-mix(in srgb, var(--hero-accent, var(--color-border-strong)) 75%, var(--color-bg-canvas));
    flex-shrink: 0;
  }

  &__name {
    max-width: 96px;
    line-height: 1.3;

    @include truncate;
  }

  &__grade {
    @include tabular-nums;

    font-size: var(--text-2xs);
    font-weight: 700;

    &--soul {
      color: var(--color-soul);
    }

    &--good {
      color: var(--color-status-good-light);
    }

    &--neutral {
      color: var(--color-text-muted);
    }

    &--warn {
      color: var(--color-status-warn-light);
    }

    &--danger {
      color: var(--color-status-danger-light);
    }
  }

  &__spinner {
    color: var(--color-soul);
    animation: spin 1s linear infinite;
  }
}

.match-roster-team {
  @include dossier-surface;

  padding: var(--space-md);
  border-top-width: 3px;

  &--amber {
    border-top-color: var(--color-team-amber);
  }

  &--sapphire {
    border-top-color: var(--color-team-sapphire);
  }

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    margin-bottom: var(--space-sm);
    padding-bottom: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__name {
    font-family: var(--font-display);
    font-size: var(--text-base);
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }
}

.match-roster-row {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  padding-right: var(--space-xs);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-default);
  }

  &--selected {
    background: var(--color-soul-soft);
    border-color: var(--color-soul-border);
  }

  &--ruiner {
    background: color-mix(in srgb, var(--color-status-danger-soft) 45%, var(--color-bg-elevated));
    border-color: var(--color-status-danger-border);
    border-left: 3px solid var(--color-status-danger);
  }

  &__rating {
    flex-shrink: 0;
  }
}

.match-roster-player {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-sm);
  flex: 1 1 auto;
  min-width: 0;
  padding: var(--space-xs) var(--space-xs) var(--space-xs) var(--space-sm);
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--radius-xs);

  @include focus-ring;

  &__portrait {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    overflow: hidden;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--hero-accent, var(--color-border-strong)) 75%, var(--color-bg-canvas));

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center top;
    }
  }

  &__fallback {
    font-family: var(--font-display);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
  }

  &__identity {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__hero-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
    min-width: 0;
  }

  &__hero {
    font-weight: 600;
    font-size: var(--text-sm);
    color: var(--color-text-primary);

    @include truncate;
  }

  &__persona {
    font-size: var(--text-xs);
    color: var(--color-text-muted);

    @include truncate;
  }

  &__ruin-note {
    font-size: var(--text-2xs);
    font-weight: 500;
    color: var(--color-status-danger-light);

    @include truncate;
  }

  &__stats {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-3xs);
  }

  &__kda {
    @include tabular-nums;

    font-size: var(--text-xs);
    color: var(--color-text-secondary);
  }

  &__souls {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);

    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-soul);
  }
}

.match-roster-grade-badge {
  width: 36px;
  padding-inline: 0;
}

.match-roster-grade {
  font-family: var(--font-display);
  font-size: var(--text-xs);
  letter-spacing: 0.04em;
}

.rating-popover {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-bottom: var(--space-2xs);
    border-bottom: 1px solid var(--color-border-subtle);
    color: var(--color-text-primary);
  }

  &__pillars {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3xs) var(--space-sm);
  }

  &__pillar {
    @include tabular-nums;

    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-2xs);

    strong {
      color: var(--color-text-primary);
    }
  }

  &__ruin {
    padding-top: var(--space-2xs);
    border-top: 1px solid var(--color-status-danger-border);
    color: var(--color-status-danger-light);
  }

  &__ruin-title {
    font-weight: 600;
    margin-bottom: var(--space-3xs);
  }

  &__ruin-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    padding-left: var(--space-md);
    list-style: disc;
  }

  &__factors {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    padding-top: var(--space-2xs);
    border-top: 1px solid var(--color-border-subtle);
    font-size: var(--text-2xs);
  }

  &__factor--pos span {
    color: var(--color-status-good-light);
    font-weight: 600;
  }

  &__factor--neg span {
    color: var(--color-status-danger-light);
    font-weight: 600;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
