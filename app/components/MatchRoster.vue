<script setup lang="ts">
import type { MatchRosterPlayer } from '~~/server/api/match/[id].get'
import { formatSouls } from '~/utils/formatters'

const props = defineProps<{
  players: MatchRosterPlayer[]
  winningTeam: 0 | 1
  selectedAccountId: number | null
  loadingAccountId?: number | null
}>()

const emit = defineEmits<{
  select: [accountId: number]
}>()

const amberPlayers = computed(() =>
  props.players.filter((p) => p.team === 0).sort((a, b) => b.netWorth - a.netWorth),
)
const sapphirePlayers = computed(() =>
  props.players.filter((p) => p.team === 1).sort((a, b) => b.netWorth - a.netWorth),
)
</script>

<template>
  <section class="roster" aria-labelledby="roster-heading">
    <header class="roster__header">
      <h2 id="roster-heading" class="roster__title">Выберите себя</h2>
    </header>

    <div class="roster__teams">
      <!-- Team 0: Amber Hand -->
      <section class="roster-team roster-team--amber" aria-labelledby="team-amber-heading">
        <header class="roster-team__header">
          <h3 id="team-amber-heading" class="roster-team__name">The Amber Hand</h3>
          <span
            class="roster-team__result"
            :class="winningTeam === 0 ? 'roster-team__result--win' : 'roster-team__result--loss'"
          >
            {{ winningTeam === 0 ? 'Победа' : 'Поражение' }}
          </span>
        </header>

        <ul class="roster-team__list">
          <li v-for="player in amberPlayers" :key="player.accountId">
            <button
              type="button"
              class="player-card"
              :class="{ 'player-card--selected': selectedAccountId === player.accountId }"
              :aria-pressed="selectedAccountId === player.accountId"
              @click="emit('select', player.accountId)"
            >
              <span class="player-card__portrait">
                <img
                  v-if="player.hero.smallImage || player.hero.cardImage"
                  :src="player.hero.smallImage || player.hero.cardImage"
                  :alt="player.hero.name"
                  width="44"
                  height="44"
                  loading="lazy"
                >
                <span v-else class="player-card__fallback" aria-hidden="true">
                  {{ player.hero.name.slice(0, 2) }}
                </span>
              </span>

              <span class="player-card__identity">
                <span class="player-card__hero-row">
                  <span class="player-card__hero">{{ player.hero.name }}</span>
                  <span
                    v-if="selectedAccountId === player.accountId"
                    class="player-card__selected-pill"
                  >
                    {{ loadingAccountId === player.accountId ? 'Анализ...' : 'Выбран' }}
                  </span>
                </span>
                <span class="player-card__persona">{{ player.personaName }}</span>
              </span>

              <dl class="player-card__stats">
                <div class="player-card__stat">
                  <dt class="sr-only">K/D/A</dt>
                  <dd class="player-card__kda">
                    {{ player.kills }} / {{ player.deaths }} / {{ player.assists }}
                  </dd>
                </div>
                <div class="player-card__stat player-card__stat--souls">
                  <dt class="sr-only">Души</dt>
                  <dd class="player-card__souls">
                    <SoulIcon :size="13" />
                    {{ formatSouls(player.netWorth) }}
                  </dd>
                </div>
              </dl>
            </button>
          </li>
        </ul>
      </section>

      <!-- Team 1: Sapphire Flame -->
      <section class="roster-team roster-team--sapphire" aria-labelledby="team-sapphire-heading">
        <header class="roster-team__header">
          <h3 id="team-sapphire-heading" class="roster-team__name">The Sapphire Flame</h3>
          <span
            class="roster-team__result"
            :class="winningTeam === 1 ? 'roster-team__result--win' : 'roster-team__result--loss'"
          >
            {{ winningTeam === 1 ? 'Победа' : 'Поражение' }}
          </span>
        </header>

        <ul class="roster-team__list">
          <li v-for="player in sapphirePlayers" :key="player.accountId">
            <button
              type="button"
              class="player-card"
              :class="{ 'player-card--selected': selectedAccountId === player.accountId }"
              :aria-pressed="selectedAccountId === player.accountId"
              @click="emit('select', player.accountId)"
            >
              <span class="player-card__portrait">
                <img
                  v-if="player.hero.smallImage || player.hero.cardImage"
                  :src="player.hero.smallImage || player.hero.cardImage"
                  :alt="player.hero.name"
                  width="44"
                  height="44"
                  loading="lazy"
                >
                <span v-else class="player-card__fallback" aria-hidden="true">
                  {{ player.hero.name.slice(0, 2) }}
                </span>
              </span>

              <span class="player-card__identity">
                <span class="player-card__hero-row">
                  <span class="player-card__hero">{{ player.hero.name }}</span>
                  <span
                    v-if="selectedAccountId === player.accountId"
                    class="player-card__selected-pill"
                  >
                    {{ loadingAccountId === player.accountId ? 'Анализ...' : 'Выбран' }}
                  </span>
                </span>
                <span class="player-card__persona">{{ player.personaName }}</span>
              </span>

              <dl class="player-card__stats">
                <div class="player-card__stat">
                  <dt class="sr-only">K/D/A</dt>
                  <dd class="player-card__kda">
                    {{ player.kills }} / {{ player.deaths }} / {{ player.assists }}
                  </dd>
                </div>
                <div class="player-card__stat player-card__stat--souls">
                  <dt class="sr-only">Души</dt>
                  <dd class="player-card__souls">
                    <SoulIcon :size="13" />
                    {{ formatSouls(player.netWorth) }}
                  </dd>
                </div>
              </dl>
            </button>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>

<style lang="scss" scoped>
.roster {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    letter-spacing: 0.04em;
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

.roster-team {
  @include deadlock-panel;
  padding: var(--space-md);
  border-top-width: 2px;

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
    padding-bottom: var(--space-xs);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__name {
    font-family: var(--font-display);
    font-size: var(--text-base);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  &__result {
    font-size: var(--text-xs);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    padding: 0.2rem 0.55rem;
    border-radius: var(--radius-xs);

    &--win {
      color: var(--color-vitality-light);
      background: var(--color-vitality-soft);
      border: 1px solid rgba(123, 186, 29, 0.35);
    }

    &--loss {
      color: var(--color-text-muted);
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid var(--color-border-subtle);
    }
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }
}

.player-card {
  position: relative;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-sm);
  width: 100%;
  padding: var(--space-xs) var(--space-sm);
  text-align: left;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    transform var(--transition-fast);
  @include focus-ring;

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-strong);
  }

  &--selected {
    background: linear-gradient(90deg, rgba(112, 248, 193, 0.12), rgba(236, 151, 25, 0.08));
    border-color: var(--color-soul);
  }

  &__portrait {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    overflow: hidden;
    border-radius: var(--radius-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__fallback {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  &__identity {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  &__hero-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  &__hero {
    font-weight: 600;
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__persona {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__stats {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
  }

  &__kda {
    @include tabular-nums;
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
  }

  &__souls {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    @include tabular-nums;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-soul);
  }

  &__selected-pill {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px 7px;
    font-size: 0.62rem;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--color-text-inverse);
    background: var(--color-soul);
    border-radius: var(--radius-pill);
  }
}
</style>
