<script setup lang="ts">
import type { MatchRosterPlayer } from '~~/shared/types/deadlock'
import { ChevronDown, ChevronUp, Loader2, Users } from '@lucide/vue'
import { formatSouls, formatTeamName } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    players: MatchRosterPlayer[]
    winningTeam: 0 | 1
    selectedAccountId: number | null
    loadingAccountId?: number | null
    compact?: boolean
  }>(),
  {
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

const teams = computed(() => [
  {
    id: 0 as const,
    name: formatTeamName(0),
    mod: 'amber' as const,
    players: props.players
      .filter(p => p.team === 0)
      .sort((a, b) => b.netWorth - a.netWorth),
  },
  {
    id: 1 as const,
    name: formatTeamName(1),
    mod: 'sapphire' as const,
    players: props.players
      .filter(p => p.team === 1)
      .sort((a, b) => b.netWorth - a.netWorth),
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
            <li v-for="player in team.players" :key="player.accountId">
              <button
                type="button"
                class="match-roster-pill"
                :class="{ 'match-roster-pill--selected': selectedAccountId === player.accountId }"
                :aria-pressed="selectedAccountId === player.accountId"
                :title="`${player.hero.name} (${player.personaName}) · ${player.kills}/${player.deaths}/${player.assists}`"
                @click="handleSelect(player.accountId)"
              >
                <img
                  v-if="player.hero.smallImage || player.hero.cardImage"
                  class="match-roster-pill__img"
                  :style="player.hero.accentColor ? { '--hero-accent': player.hero.accentColor } : undefined"
                  :src="player.hero.smallImage || player.hero.cardImage"
                  alt=""
                  aria-hidden="true"
                  width="24"
                  height="24"
                >
                <span class="match-roster-pill__name">{{ player.hero.name }}</span>
                <Loader2
                  v-if="loadingAccountId === player.accountId"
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
          {{ selectedAccountId === null ? 'Выберите героя для разбора' : 'Состав матча' }}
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
            <li v-for="player in team.players" :key="player.accountId">
              <button
                type="button"
                class="match-roster-player"
                :class="{ 'match-roster-player--selected': selectedAccountId === player.accountId }"
                :aria-pressed="selectedAccountId === player.accountId"
                @click="handleSelect(player.accountId)"
              >
                <span
                  class="match-roster-player__portrait"
                  :style="player.hero.accentColor ? { '--hero-accent': player.hero.accentColor } : undefined"
                >
                  <img
                    v-if="player.hero.smallImage || player.hero.cardImage"
                    :src="player.hero.smallImage || player.hero.cardImage"
                    alt=""
                    aria-hidden="true"
                    width="40"
                    height="40"
                    loading="lazy"
                  >
                  <span v-else class="match-roster-player__fallback" aria-hidden="true">
                    {{ player.hero.name.slice(0, 2) }}
                  </span>
                </span>

                <span class="match-roster-player__identity">
                  <span class="match-roster-player__hero-row">
                    <span class="match-roster-player__hero">{{ player.hero.name }}</span>
                    <UiBadge
                      v-if="selectedAccountId === player.accountId"
                      tone="soul"
                    >
                      {{ loadingAccountId === player.accountId ? 'Анализ...' : 'Выбран' }}
                    </UiBadge>
                  </span>
                  <span class="match-roster-player__persona">{{ player.personaName }}</span>
                </span>

                <span class="match-roster-player__stats">
                  <span class="match-roster-player__stat">
                    <span class="sr-only">
                      K/D/A
                    </span>
                    <span class="match-roster-player__kda">
                      {{ player.kills }} / {{ player.deaths }} / {{ player.assists }}
                    </span>
                  </span>
                  <span class="match-roster-player__stat">
                    <span class="sr-only">
                      Души
                    </span>
                    <span class="match-roster-player__souls">
                      <SoulIcon :size="12" />
                      {{ formatSouls(player.netWorth) }}
                    </span>
                  </span>
                </span>
              </button>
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
    max-width: 112px;
    line-height: 1.3;

    @include truncate;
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

.match-roster-player {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-sm);
  width: 100%;
  padding: var(--space-xs) var(--space-sm);
  text-align: left;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);

  @include focus-ring;

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-default);
  }

  &--selected {
    background: var(--color-soul-soft);
    border-color: var(--color-soul-border);
  }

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

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
