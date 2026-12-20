<script setup lang="ts">
import type { ThreatProfile } from '~~/shared/types/deadlock'
import { formatSeverityLabel } from '~/utils/formatters'

const props = defineProps<{
  threat: ThreatProfile
}>()

const economyLabel = computed(() => {
  const diff = props.threat.context.netWorthDiffPct
  const sign = diff > 0 ? '+' : ''
  if (props.threat.context.economyState === 'ahead') return `Впереди (${sign}${diff}%)`
  if (props.threat.context.economyState === 'behind') return `Отставание (${diff}%)`
  return `Ровно (${sign}${diff}%)`
})

const laneOpponentsLabel = computed(() =>
  props.threat.context.laneOpponents.map((o) => o.heroName).join(', '),
)
</script>

<template>
  <section class="threat-card" aria-labelledby="threat-profile-heading">
    <header class="threat-card__header">
      <h2 id="threat-profile-heading" class="threat-card__title">Угрозы матча</h2>
    </header>

    <!-- Incoming damage bar -->
    <div class="damage-split">
      <div class="damage-split__head">
        <span class="damage-split__label">Входящий урон по тебе</span>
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
            <CategoryIcon name="bulletDamage" :size="15" />
            Bullet
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.bulletPct }}%</strong>
            <span>({{ threat.incomingDamage.bullet.toLocaleString('ru-RU') }})</span>
          </dd>
        </div>

        <div class="damage-split__legend-item">
          <dt>
            <CategoryIcon name="spiritDamage" :size="15" />
            Spirit
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.spiritPct }}%</strong>
            <span>({{ threat.incomingDamage.spirit.toLocaleString('ru-RU') }})</span>
          </dd>
        </div>

        <div class="damage-split__legend-item">
          <dt>
            <CategoryIcon name="meleeDamage" :size="15" />
            Melee
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.meleePct }}%</strong>
            <span>({{ threat.incomingDamage.melee.toLocaleString('ru-RU') }})</span>
          </dd>
        </div>
      </dl>
    </div>

    <!-- 4 Threat Metric Cards -->
    <dl class="threat-grid">
      <div class="threat-metric" :class="`threat-metric--${threat.severities.spiritThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="spiritResist" :size="18" />
          Spirit-угроза
        </dt>
        <dd class="threat-metric__value">{{ threat.incomingDamage.spiritPct }}%</dd>
        <dd class="threat-metric__meta">
          <span class="severity-pill" :class="`severity-pill--${threat.severities.spiritThreat}`">
            {{ formatSeverityLabel(threat.severities.spiritThreat) }}
          </span>
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.bulletThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="bulletResist" :size="18" />
          Bullet-угроза
        </dt>
        <dd class="threat-metric__value">{{ threat.incomingDamage.bulletPct }}%</dd>
        <dd class="threat-metric__meta">
          <span class="severity-pill" :class="`severity-pill--${threat.severities.bulletThreat}`">
            {{ formatSeverityLabel(threat.severities.bulletThreat) }}
          </span>
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.healThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="heal" :size="18" />
          Хил врагов
        </dt>
        <dd class="threat-metric__value">
          {{ threat.enemyHealingPerMin.toLocaleString('ru-RU') }}<span>/мин</span>
        </dd>
        <dd class="threat-metric__meta">
          <span class="severity-pill" :class="`severity-pill--${threat.severities.healThreat}`">
            {{ formatSeverityLabel(threat.severities.healThreat) }}
          </span>
          <span class="threat-metric__hint">
            {{ threat.enemySustainItemCount }} слота сустейна
          </span>
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.ccThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="stun" :size="18" />
          Контроль (CC)
        </dt>
        <dd class="threat-metric__value">
          {{ threat.enemyCcSeconds.hardCc }}<span>с</span>
        </dd>
        <dd class="threat-metric__meta">
          <span class="severity-pill" :class="`severity-pill--${threat.severities.ccThreat}`">
            {{ formatSeverityLabel(threat.severities.ccThreat) }}
          </span>
          <span class="threat-metric__hint">
            + {{ threat.enemyCcSeconds.slow }}с замедлений
          </span>
        </dd>
      </div>
    </dl>

    <!-- Enemy Defense & Mobility strip -->
    <dl class="threat-foot">
      <div class="threat-foot__item">
        <dt>
          <CategoryIcon name="bulletResist" :size="14" />
          Bullet-броня у врагов:
        </dt>
        <dd>{{ threat.enemyDefenses.bulletResistItems }} слота</dd>
      </div>
      <div class="threat-foot__item">
        <dt>
          <CategoryIcon name="spiritResist" :size="14" />
          Spirit-броня у врагов:
        </dt>
        <dd>{{ threat.enemyDefenses.spiritResistItems }} слота</dd>
      </div>
      <div class="threat-foot__item">
        <dt>
          <CategoryIcon name="knockdown" :size="14" />
          Мобильных / ченелинг целей:
        </dt>
        <dd>{{ threat.enemyMobilityThreats }}</dd>
      </div>
      <div class="threat-foot__item">
        <dt>Экономика:</dt>
        <dd>{{ economyLabel }}</dd>
      </div>
      <div class="threat-foot__item">
        <dt>Фокус по тебе:</dt>
        <dd>{{ threat.context.focusPressure }}x от ср. команды</dd>
      </div>
      <div v-if="laneOpponentsLabel" class="threat-foot__item">
        <dt>Противники на линии:</dt>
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
  </section>
</template>

<style lang="scss" scoped>
.threat-card {
  @include deadlock-panel;
  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    letter-spacing: 0.04em;
  }
}

.damage-split {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-sm);
  }

  &__label {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__total {
    @include tabular-nums;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__bar {
    display: flex;
    height: 12px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
  }

  &__segment {
    height: 100%;
    transition: width var(--transition-base);

    &--bullet {
      background: linear-gradient(90deg, var(--color-weapon-mid), var(--color-weapon));
    }

    &--spirit {
      background: linear-gradient(90deg, var(--color-spirit-mid), var(--color-spirit));
    }

    &--melee {
      background: linear-gradient(90deg, var(--color-vitality-mid), var(--color-vitality));
    }
  }

  &__legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm) var(--space-lg);
    margin-top: var(--space-2xs);
  }

  &__legend-item {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);

    dt {
      display: inline-flex;
      align-items: center;
      gap: 5px;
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
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &--high {
    border-color: rgba(224, 82, 82, 0.42);
    background: linear-gradient(180deg, rgba(224, 82, 82, 0.08), var(--color-bg-elevated));
  }

  &--medium {
    border-color: rgba(236, 151, 25, 0.34);
  }

  &__label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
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
    font-size: 0.7rem;
    color: var(--color-text-muted);
  }
}

.severity-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  border-radius: var(--radius-xs);

  &--high {
    color: var(--color-status-danger-light);
    background: var(--color-status-danger-soft);
  }

  &--medium {
    color: var(--color-weapon-light);
    background: var(--color-status-warn-soft);
  }

  &--low {
    color: var(--color-vitality-light);
    background: var(--color-status-good-soft);
  }
}

.threat-foot {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm) var(--space-lg);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);
  font-size: var(--text-xs);

  &__item {
    display: inline-flex;
    align-items: center;
    gap: 6px;

    dt {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--color-text-muted);
    }

    dd {
      @include tabular-nums;
      font-weight: 600;
      color: var(--color-text-primary);
    }
  }
}
</style>
