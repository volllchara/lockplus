<script setup lang="ts">
import type {
  MatchRosterPlayer,
  PlayerPerformanceRating,
  PlayerRatingPillarKey,
  ResolvedBadgeInfo,
} from '~~/shared/types/deadlock'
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
    teamRanks?: [ResolvedBadgeInfo | null, ResolvedBadgeInfo | null]
    loadingAccountId?: number | null
    compact?: boolean
    embedded?: boolean
  }>(),
  {
    ratings: () => [],
    teamRanks: () => [null, null],
    loadingAccountId: null,
    compact: false,
    embedded: false,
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
    rank: props.teamRanks?.[0] ?? null,
    entries: buildTeamEntries(0),
  },
  {
    id: 1 as const,
    name: formatTeamName(1),
    mod: 'sapphire' as const,
    rank: props.teamRanks?.[1] ?? null,
    entries: buildTeamEntries(1),
  },
])

function formatPlayerRankTooltip(player: MatchRosterPlayer): string {
  if (!player.rank)
    return ''
  return player.rankSource === 'current'
    ? `Текущий ранг игрока: ${player.rank.label}`
    : `Ранг в матче: ${player.rank.label}`
}

function handleSelect(accountId: number) {
  emit('select', accountId)
  if (!props.compact)
    isExpanded.value = false
}
</script>

<template>
  <section
    class="match-roster"
    :class="{ 'match-roster--embedded': embedded }"
    :aria-labelledby="embedded ? undefined : 'match-roster-heading'"
  >
    <!-- Compact quick-switcher (used in rail or collapsed state) -->
    <div v-if="compact || (selectedAccountId !== null && !isExpanded)" class="match-roster-bar">
      <div class="match-roster-bar__head">
        <span id="match-roster-heading" class="match-roster-bar__label">
          <Users :size="13" :stroke-width="2.1" aria-hidden="true" />
          Герои дела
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
                :title="`${entry.player.hero.name} (${entry.player.personaName})${entry.player.rank ? ` · ${entry.player.rank.label}` : ''} · ${entry.player.kills}/${entry.player.deaths}/${entry.player.assists}${entry.rating ? ` · ${entry.rating.grade} (${entry.rating.score})` : ''}`"
                @click="handleSelect(entry.player.accountId)"
              >
                <span class="match-roster-pill__portrait">
                  <img
                    v-if="entry.player.hero.cardImage || entry.player.hero.smallImage"
                    class="match-roster-pill__img"
                    :src="entry.player.hero.cardImage || entry.player.hero.smallImage"
                    alt=""
                    aria-hidden="true"
                    width="24"
                    height="28"
                  >
                </span>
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
      <header v-if="!embedded" class="match-roster__header">
        <div class="match-roster__titles">
          <span class="match-roster__eyebrow">КЛИКНИТЕ ПО ГЕРОЮ ДЛЯ ДОСЬЕ</span>
          <h2 id="match-roster-heading" class="match-roster__title">
            {{ selectedAccountId === null ? 'Состав и оценки матча' : 'Состав матча' }}
          </h2>
        </div>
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
            <div class="match-roster-team__meta">
              <RankBadge
                v-if="team.rank"
                :rank="team.rank"
                size="xs"
                variant="tag"
                :title="`Средний ранг команды: ${team.rank.label}`"
              />
              <UiBadge
                :variant="winningTeam === team.id ? 'stamp' : 'tag'"
                :tone="winningTeam === team.id ? 'accent' : 'neutral'"
              >
                {{ winningTeam === team.id ? 'Победа' : 'Поражение' }}
              </UiBadge>
            </div>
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
                <span class="match-roster-player__portrait">
                  <img
                    v-if="entry.player.hero.cardImage || entry.player.hero.smallImage"
                    :src="entry.player.hero.cardImage || entry.player.hero.smallImage"
                    alt=""
                    aria-hidden="true"
                    width="40"
                    height="48"
                    loading="lazy"
                  >
                  <span v-else class="match-roster-player__fallback" aria-hidden="true">
                    {{ entry.player.hero.name.slice(0, 2) }}
                  </span>
                </span>

                <span class="match-roster-player__identity">
                  <span class="match-roster-player__hero-row">
                    <span
                      class="match-roster-player__hero"
                      :title="entry.player.hero.name"
                    >
                      {{ entry.player.hero.name }}
                    </span>
                    <UiBadge
                      v-if="entry.verdict"
                      variant="stamp"
                      :tone="verdictToBadgeTone(entry.verdict)"
                      size="sm"
                      :title="entry.verdict === 'svp' ? 'SVP - лучший игрок проигравшей команды' : undefined"
                    >
                      {{ formatVerdictLabel(entry.verdict, entry.rating?.abandonMatchTimeS) }}
                    </UiBadge>
                    <UiBadge
                      v-if="entry.rating?.offMetaFlair?.kind === 'chef'"
                      variant="tag"
                      tone="neutral"
                      size="sm"
                      :title="entry.rating.offMetaFlair.detail"
                    >
                      <ChefHat :size="12" :stroke-width="2" aria-hidden="true" />
                      {{ entry.rating.offMetaFlair.label }}
                    </UiBadge>
                    <UiBadge
                      v-if="selectedAccountId === entry.player.accountId"
                      variant="stamp"
                      tone="soul"
                    >
                      {{ loadingAccountId === entry.player.accountId ? 'Анализ...' : 'Выбран' }}
                    </UiBadge>
                  </span>
                  <span class="match-roster-player__meta">
                    <span class="match-roster-player__persona" :title="entry.player.personaName">{{ entry.player.personaName }}</span>
                    <RankBadge
                      v-if="entry.player.rank"
                      class="match-roster-player__rank"
                      :rank="entry.player.rank"
                      size="xs"
                      variant="inline"
                      :title="formatPlayerRankTooltip(entry.player)"
                    />
                  </span>
                  <span
                    v-if="entry.rating?.isRuiner && entry.rating.ruinReasons[0]"
                    class="match-roster-player__ruin-note"
                    :title="`Просадка: ${entry.rating.ruinReasons.join(' · ')}`"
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
                      variant="stamp"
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
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-sm);
  }

  &__titles {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  &__eyebrow {
    @include eyebrow-label;
  }

  &__title {
    @include type-section-title;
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
  @include comic-panel(var(--shadow-ink-md));

  padding: var(--space-sm);
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-bottom: var(--space-2xs);
    border-bottom: 1px dashed var(--color-border-default);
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
    border-left: 3px solid var(--color-border-default);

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
  min-height: 34px;
  padding: 2px var(--space-xs) 2px 3px;
  font-size: var(--text-2xs);
  font-weight: 600;
  color: var(--color-text-secondary);
  background: var(--color-bg-elevated);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast),
    transform var(--transition-fast);

  @include focus-ring;

  &:hover {
    color: var(--color-text-primary);
    background: var(--color-bg-hover);
  }

  &--selected {
    color: var(--color-caption-fg);
    background: var(--color-caption-bg);
    border-color: var(--color-border-ink);
  }

  &__portrait {
    display: block;
    width: 24px;
    height: 28px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: 1px;
    overflow: hidden;
    flex-shrink: 0;
  }

  &__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 12%;
  }

  &__name {
    max-width: 92px;
    line-height: 1.2;

    @include truncate;
  }

  &__grade {
    @include tabular-nums;

    font-size: var(--text-2xs);
    font-weight: 600;

    &--soul {
      color: var(--color-soul-text);
    }

    &--good {
      color: var(--color-good-text);
    }

    &--neutral {
      color: var(--color-text-muted);
    }

    &--warn {
      color: var(--color-brass-text);
    }

    &--danger {
      color: var(--color-danger-text);
    }
  }

  &--selected .match-roster-pill__grade {
    color: inherit;
  }

  &__spinner {
    color: var(--color-border-brass);
    animation: spin 1s linear infinite;
  }
}

.match-roster-team {
  @include comic-panel(var(--shadow-ink-md));

  padding: var(--space-md);
  border-top-width: 3px;

  .match-roster--embedded & {
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-subtle);
    border-top-width: 3px;
    border-radius: var(--radius-sm);
    box-shadow: none;
  }

  &--amber {
    border-top-color: var(--color-team-amber);
  }

  &--sapphire {
    border-top-color: var(--color-team-sapphire);
  }

  &__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-sm);
    margin-bottom: var(--space-sm);
    padding-bottom: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__meta {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
  }

  &__name {
    font-size: var(--text-base);
    font-weight: 600;
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }
}

.match-roster-row {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  padding-right: var(--space-xs);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-xs);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-strong);
  }

  &--selected {
    border-left: 3px solid var(--color-border-brass);
  }

  &--ruiner {
    border-left: 3px solid var(--color-status-danger);
  }

  &__rating {
    flex-shrink: 0;
  }
}

.match-roster-player {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  grid-template-areas:
    'portrait identity'
    'portrait stats';
  align-items: center;
  gap: var(--space-2xs) var(--space-sm);
  flex: 1 1 auto;
  min-width: 0;
  padding: var(--space-xs) var(--space-xs) var(--space-xs) var(--space-sm);
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--radius-xs);

  @include focus-ring;

  @include bp-sm {
    grid-template-columns: 40px minmax(0, 1fr) auto;
    grid-template-areas: 'portrait identity stats';
    gap: var(--space-sm);
  }

  &__portrait {
    grid-area: portrait;
    display: grid;
    place-items: center;
    width: 40px;
    height: 48px;
    aspect-ratio: 5 / 6;
    overflow: hidden;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 12%;
    }
  }

  &__fallback {
    font-family: var(--font-display);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
  }

  &__identity {
    grid-area: identity;
    display: flex;
    flex-direction: column;
    gap: 2px;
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
    @include type-card-title;
    @include truncate;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px var(--space-xs);
    min-width: 0;
  }

  &__persona {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    min-width: 0;
    flex: 0 1 auto;

    @include truncate;
  }

  &__rank {
    flex-shrink: 0;
  }

  &__ruin-note {
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-danger-text);

    @include truncate;
  }

  &__stats {
    grid-area: stats;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs) var(--space-sm);

    @include bp-sm {
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
    }
  }

  &__kda {
    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__souls {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);

    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-soul-text);
  }
}

.match-roster-grade-badge {
  min-width: 38px;
  padding-inline: var(--space-2xs);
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
    border-bottom: 1px dashed var(--color-border-default);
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
    border-top: 1px dashed var(--color-status-danger);
    color: var(--color-danger-text);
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
    border-top: 1px dashed var(--color-border-default);
    font-size: var(--text-2xs);
  }

  &__factor--pos span {
    color: var(--color-good-text);
    font-weight: 600;
  }

  &__factor--neg span {
    color: var(--color-danger-text);
    font-weight: 600;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
