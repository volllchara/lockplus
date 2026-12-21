<script setup lang="ts">
import type { ThreatProfile, ThreatSeverity } from '~~/shared/types/deadlock'
import { formatSeverityLabel } from '~/utils/formatters'

const props = defineProps<{
  threat: ThreatProfile
}>()

const economyLabel = computed(() => {
  const diff = props.threat.context.netWorthDiffPct
  const sign = diff > 0
    ? '+'
    : ''
  if (props.threat.context.economyState === 'ahead')
    return `Впереди (${sign}${diff}%)`
  if (props.threat.context.economyState === 'behind')
    return `Отставание (${diff}%)`
  return `Ровно (${sign}${diff}%)`
})

const laneOpponentsLabel = computed(() =>
  props.threat.context.laneOpponents.map(o => o.heroName).join(', '),
)

const phaseRows = computed(() => {
  const bp = props.threat.incomingDamage.byPhase
  if (!bp)
    return []
  return [
    { key: 'lane', label: 'Линия (0-9м)', data: bp.lane },
    { key: 'mid', label: 'Мид (9-20м)', data: bp.mid },
    { key: 'late', label: 'Лейт (20м+)', data: bp.late },
  ].filter(row => row.data.total > 0)
})

function severityTone(severity: ThreatSeverity): 'danger' | 'warn' | 'good' {
  if (severity === 'high')
    return 'danger'
  if (severity === 'medium')
    return 'warn'
  return 'good'
}

function sourceTypeLabel(type: 'bullet' | 'spirit' | 'melee'): string {
  if (type === 'bullet')
    return 'Bullet'
  if (type === 'spirit')
    return 'Spirit'
  return 'Melee'
}
</script>

<template>
  <UiPanel title="Профиль угроз" heading-id="threat-profile-heading">
    <!-- Incoming pre-mitigation + lethal damage bar -->
    <div class="damage-split">
      <div class="damage-split__head">
        <span class="damage-split__label">
          Входящий урон по тебе
          <span v-if="threat.incomingDamage.mitigated" class="damage-split__note">
            (до резистов · заблокировано {{ threat.incomingDamage.mitigated.total.toLocaleString('ru-RU') }})
          </span>
        </span>
        <span class="damage-split__total">
          {{ threat.incomingDamage.total.toLocaleString('ru-RU') }} ед.
        </span>
      </div>

      <div
        class="damage-split__bar"
        role="img"
        :aria-label="`Входящий урон: Bullet ${threat.incomingDamage.bulletPct}%, Spirit ${threat.incomingDamage.spiritPct}%, Melee ${threat.incomingDamage.meleePct}%`"
      >
        <span
          class="damage-split__segment damage-split__segment--bullet"
          :style="{ width: `${threat.incomingDamage.bulletPct}%` }"
        />
        <span
          class="damage-split__segment damage-split__segment--spirit"
          :style="{ width: `${threat.incomingDamage.spiritPct}%` }"
        />
        <span
          v-if="threat.incomingDamage.meleePct > 0"
          class="damage-split__segment damage-split__segment--melee"
          :style="{ width: `${threat.incomingDamage.meleePct}%` }"
        />
      </div>

      <dl class="damage-split__legend">
        <div class="damage-split__legend-item">
          <dt>
            <CategoryIcon name="bulletDamage" :size="14" />
            Bullet
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.bulletPct }}%</strong>
            <span>({{ threat.incomingDamage.bullet.toLocaleString('ru-RU') }})</span>
          </dd>
        </div>

        <div class="damage-split__legend-item">
          <dt>
            <CategoryIcon name="spiritDamage" :size="14" />
            Spirit
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.spiritPct }}%</strong>
            <span>({{ threat.incomingDamage.spirit.toLocaleString('ru-RU') }})</span>
          </dd>
        </div>

        <div class="damage-split__legend-item">
          <dt>
            <CategoryIcon name="meleeDamage" :size="14" />
            Melee
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.meleePct }}%</strong>
            <span>({{ threat.incomingDamage.melee.toLocaleString('ru-RU') }})</span>
          </dd>
        </div>

        <div v-if="threat.incomingDamage.lethal" class="damage-split__legend-item damage-split__legend-item--lethal">
          <dt>Летальный урон:</dt>
          <dd>
            {{ threat.incomingDamage.lethal.bulletPct }}% Bullet /
            {{ threat.incomingDamage.lethal.spiritPct }}% Spirit
          </dd>
        </div>
      </dl>
    </div>

    <!-- Phase breakdown (Lane / Mid / Late) -->
    <div v-if="phaseRows.length > 0" class="phase-strip">
      <div v-for="phase in phaseRows" :key="phase.key" class="phase-card">
        <div class="phase-card__head">
          <span class="phase-card__title">{{ phase.label }}</span>
          <span class="phase-card__total">{{ phase.data.total.toLocaleString('ru-RU') }}</span>
        </div>
        <div
          class="phase-card__bar"
          role="img"
          :aria-label="`${phase.label}: Bullet ${phase.data.bulletPct}%, Spirit ${phase.data.spiritPct}%, Melee ${phase.data.meleePct}%`"
        >
          <span class="phase-card__seg phase-card__seg--bullet" :style="{ width: `${phase.data.bulletPct}%` }" />
          <span class="phase-card__seg phase-card__seg--spirit" :style="{ width: `${phase.data.spiritPct}%` }" />
          <span
            v-if="phase.data.meleePct > 0"
            class="phase-card__seg phase-card__seg--melee"
            :style="{ width: `${phase.data.meleePct}%` }"
          />
        </div>
        <div class="phase-card__pcts">
          <span>B {{ phase.data.bulletPct }}%</span>
          <span>S {{ phase.data.spiritPct }}%</span>
          <span v-if="phase.data.meleePct > 0">M {{ phase.data.meleePct }}%</span>
        </div>
      </div>
    </div>

    <!-- 4 Threat Metric Cards -->
    <dl class="threat-grid">
      <div class="threat-metric" :class="`threat-metric--${threat.severities.spiritThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="spiritResist" :size="16" />
          Spirit-угроза
        </dt>
        <dd class="threat-metric__value">
          {{ threat.incomingDamage.spiritPct }}%
        </dd>
        <dd class="threat-metric__meta">
          <UiBadge :tone="severityTone(threat.severities.spiritThreat)">
            {{ formatSeverityLabel(threat.severities.spiritThreat) }}
          </UiBadge>
          <span v-if="threat.incomingDamage.mitigated" class="threat-metric__hint">
            заблок. {{ threat.incomingDamage.mitigated.spirit.toLocaleString('ru-RU') }}
          </span>
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.bulletThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="bulletResist" :size="16" />
          Bullet-угроза
        </dt>
        <dd class="threat-metric__value">
          {{ threat.incomingDamage.bulletPct }}%
        </dd>
        <dd class="threat-metric__meta">
          <UiBadge :tone="severityTone(threat.severities.bulletThreat)">
            {{ formatSeverityLabel(threat.severities.bulletThreat) }}
          </UiBadge>
          <span v-if="threat.incomingDamage.mitigated" class="threat-metric__hint">
            заблок. {{ threat.incomingDamage.mitigated.bullet.toLocaleString('ru-RU') }}
          </span>
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.healThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="heal" :size="16" />
          Сустейн врагов
        </dt>
        <dd class="threat-metric__value">
          {{ threat.enemyHealingPerMin.toLocaleString('ru-RU') }}<span>/мин</span>
        </dd>
        <dd class="threat-metric__meta">
          <UiBadge :tone="severityTone(threat.severities.healThreat)">
            {{ formatSeverityLabel(threat.severities.healThreat) }}
          </UiBadge>
          <span class="threat-metric__hint">
            {{ threat.enemySustainItemCount }} сл.
            <template v-if="threat.enemyHealingDetails">
              · {{ threat.enemyHealingDetails.sustainToDamageRatioPct }}% от урона
            </template>
          </span>
        </dd>
        <dd
          v-if="threat.enemyHealingDetails && threat.enemyHealingDetails.allyAntiHealCoveragePct > 0"
          class="threat-metric__sub"
        >
          Антихил команды: {{ threat.enemyHealingDetails.allyAntiHealCoveragePct }}%
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.ccThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="stun" :size="16" />
          Контроль (CC)
        </dt>
        <dd class="threat-metric__value">
          {{ threat.enemyCcSeconds.hardCc }}<span>с</span>
        </dd>
        <dd class="threat-metric__meta">
          <UiBadge :tone="severityTone(threat.severities.ccThreat)">
            {{ formatSeverityLabel(threat.severities.ccThreat) }}
          </UiBadge>
          <span class="threat-metric__hint">
            <template v-if="threat.enemyCcSeconds.hardCcPerMin !== undefined">
              {{ threat.enemyCcSeconds.hardCcPerMin }} с/мин ·
            </template>
            +{{ threat.enemyCcSeconds.slow }}с замедл.
          </span>
        </dd>
      </div>
    </dl>

    <!-- Top-5 Incoming Damage Sources -->
    <div v-if="threat.incomingDamage.topSources && threat.incomingDamage.topSources.length > 0" class="top-sources">
      <h3 class="top-sources__heading">
        Топ источников урона по тебе
      </h3>
      <ul class="top-sources__list">
        <li
          v-for="src in threat.incomingDamage.topSources"
          :key="`${src.dealerSlot}-${src.sourceName}`"
          class="top-sources__item"
          :class="`top-sources__item--${src.damageType}`"
        >
          <div class="top-sources__info">
            <span class="top-sources__hero">{{ src.heroName }}</span>
            <span class="top-sources__name">{{ src.label }}</span>
          </div>
          <div class="top-sources__nums">
            <UiBadge tone="neutral" size="sm">
              {{ sourceTypeLabel(src.damageType) }}
            </UiBadge>
            <strong class="top-sources__dmg">{{ src.damage.toLocaleString('ru-RU') }}</strong>
            <span v-if="src.lethalDamage > 0" class="top-sources__lethal">
              летал. {{ src.lethalDamage.toLocaleString('ru-RU') }}
            </span>
          </div>
        </li>
      </ul>
    </div>

    <!-- Context strip with real multiplicative enemy resists & Player Combat EHP -->
    <dl class="threat-foot">
      <div class="threat-foot__item">
        <dt>Bullet-броня врагов:</dt>
        <dd>
          <template v-if="threat.enemyDefenses.weightedBulletResistPct !== undefined">
            ~{{ threat.enemyDefenses.weightedBulletResistPct }}% ({{ threat.enemyDefenses.bulletResistItems }} сл.)
          </template>
          <template v-else>
            {{ threat.enemyDefenses.bulletResistItems }} сл.
          </template>
        </dd>
      </div>
      <div class="threat-foot__item">
        <dt>Spirit-броня врагов:</dt>
        <dd>
          <template v-if="threat.enemyDefenses.weightedSpiritResistPct !== undefined">
            ~{{ threat.enemyDefenses.weightedSpiritResistPct }}% ({{ threat.enemyDefenses.spiritResistItems }} сл.)
          </template>
          <template v-else>
            {{ threat.enemyDefenses.spiritResistItems }} сл.
          </template>
        </dd>
      </div>
      <div v-if="threat.playerCombatEhp" class="threat-foot__item">
        <dt>Твой боевой EHP:</dt>
        <dd class="threat-foot__ehp">
          {{ threat.playerCombatEhp.weightedEhp.toLocaleString('ru-RU') }}
          <span>({{ threat.playerCombatEhp.bulletResistPct }}% B / {{ threat.playerCombatEhp.spiritResistPct }}% S)</span>
        </dd>
      </div>
      <div class="threat-foot__item">
        <dt>Мобильные цели:</dt>
        <dd>{{ threat.enemyMobilityThreats }}</dd>
      </div>
      <div class="threat-foot__item">
        <dt>Экономика:</dt>
        <dd>{{ economyLabel }}</dd>
      </div>
      <div class="threat-foot__item">
        <dt>Фокус по тебе:</dt>
        <dd>{{ threat.context.focusPressure }}x</dd>
      </div>
      <div v-if="laneOpponentsLabel" class="threat-foot__item">
        <dt>Линия:</dt>
        <dd>{{ laneOpponentsLabel }}</dd>
      </div>
      <div class="threat-foot__item">
        <dt>Урон союзников:</dt>
        <dd>
          {{ threat.context.allyDamageSplit.bulletPct }}% Bullet /
          {{ threat.context.allyDamageSplit.spiritPct }}% Spirit
        </dd>
      </div>
    </dl>
  </UiPanel>
</template>

<style lang="scss" scoped>
.damage-split {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-sm);
  }

  &__label {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__note {
    font-weight: 400;
    color: var(--color-text-muted);
  }

  &__total {
    @include tabular-nums;

    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__bar {
    display: flex;
    height: 10px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
  }

  &__segment {
    height: 100%;
    transition: width var(--transition-base);

    &--bullet {
      background: var(--color-weapon);
    }

    &--spirit {
      background: var(--color-spirit);
    }

    &--melee {
      background: var(--color-vitality);
    }
  }

  &__legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs) var(--space-lg);
  }

  &__legend-item {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);

    &--lethal {
      color: var(--color-status-danger-light);
    }

    dt {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-weight: 600;
    }

    dd {
      @include tabular-nums;

      color: var(--color-text-primary);

      span {
        margin-left: 4px;
        color: var(--color-text-muted);
      }
    }
  }
}

.phase-strip {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-xs);

  @include bp-sm {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.phase-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
    font-size: var(--text-2xs);
  }

  &__title {
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__total {
    @include tabular-nums;

    color: var(--color-text-muted);
  }

  &__bar {
    display: flex;
    height: 6px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: var(--color-bg-elevated);
  }

  &__seg {
    height: 100%;

    &--bullet {
      background: var(--color-weapon);
    }

    &--spirit {
      background: var(--color-spirit);
    }

    &--melee {
      background: var(--color-vitality);
    }
  }

  &__pcts {
    @include tabular-nums;

    display: flex;
    gap: var(--space-sm);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }
}

.threat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-sm);

  @include bp-md {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.threat-metric {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &--high {
    border-color: var(--color-status-danger-border);
  }

  &--medium {
    border-color: var(--color-status-warn-border);
  }

  &__label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__value {
    @include tabular-nums;

    font-size: var(--text-xl);
    font-weight: 700;
    color: var(--color-text-primary);

    span {
      font-size: var(--text-xs);
      font-weight: 500;
      color: var(--color-text-muted);
      margin-left: 2px;
    }
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  &__hint {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__sub {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-soul);
  }
}

.top-sources {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__heading {
    @include eyebrow-label;
  }

  &__list {
    display: grid;
    grid-template-columns: 1fr;
    gap: 6px;

    @include bp-md {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  &__item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    padding: 6px var(--space-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    border-left-width: 2px;
    border-radius: var(--radius-xs);

    &--bullet {
      border-left-color: var(--color-weapon);
    }

    &--spirit {
      border-left-color: var(--color-spirit);
    }

    &--melee {
      border-left-color: var(--color-vitality);
    }
  }

  &__info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  &__hero {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__name {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__nums {
    @include tabular-nums;

    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    flex-shrink: 0;
  }

  &__dmg {
    font-size: var(--text-xs);
    color: var(--color-text-primary);
  }

  &__lethal {
    font-size: var(--text-2xs);
    color: var(--color-status-danger-light);
  }
}

.threat-foot {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs) var(--space-lg);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);
  font-size: var(--text-xs);

  &__item {
    display: inline-flex;
    align-items: center;
    gap: 5px;

    dt {
      color: var(--color-text-muted);
    }

    dd {
      @include tabular-nums;

      font-weight: 600;
      color: var(--color-text-primary);
    }
  }

  &__ehp {
    color: var(--color-soul);

    span {
      margin-left: 4px;
      font-weight: 400;
      color: var(--color-text-muted);
    }
  }
}
</style>
