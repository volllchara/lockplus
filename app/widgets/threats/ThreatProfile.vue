<script setup lang="ts">
import type { ThreatProfile } from '~~/shared/types/deadlock'
import type { MeterSegment } from '~/components/ui/Meter.vue'
import {
  LANE_PHASE_CUTOFF_MIN,
  MID_PHASE_CUTOFF_MIN,
} from '~~/shared/constants/analysis-thresholds'
import { formatNumber, formatSeverityLabel, severityToBadgeTone } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    threat: ThreatProfile
    headingId?: string
  }>(),
  {
    headingId: 'threat-profile-heading',
  },
)

const { t } = useI18n()

const economyLabel = computed(() => {
  const diff = props.threat.context.netWorthDiffPct
  const signed = `${diff > 0
    ? '+'
    : ''}${diff}`
  if (props.threat.context.economyState === 'ahead')
    return t('threats.profile.economyAhead', { diff: signed })
  if (props.threat.context.economyState === 'behind')
    return t('threats.profile.economyBehind', { diff })
  return t('threats.profile.economyEven', { diff: signed })
})

const laneOpponentsLabel = computed(() =>
  props.threat.context.laneOpponents.map(o => o.heroName).join(', '),
)

function buildDamageSegments(bulletPct: number, spiritPct: number, meleePct: number): MeterSegment[] {
  const segs: MeterSegment[] = [
    { key: 'bullet', pct: bulletPct, tone: 'weapon' },
    { key: 'spirit', pct: spiritPct, tone: 'spirit' },
  ]
  if (meleePct > 0)
    segs.push({ key: 'melee', pct: meleePct, tone: 'vitality' })
  return segs
}

const totalDamageSegments = computed(() =>
  buildDamageSegments(
    props.threat.incomingDamage.bulletPct,
    props.threat.incomingDamage.spiritPct,
    props.threat.incomingDamage.meleePct,
  ),
)

const phaseRows = computed(() => {
  const bp = props.threat.incomingDamage.byPhase
  if (!bp)
    return []
  return [
    {
      key: 'lane',
      label: t('threats.profile.phaseLane', { cutoff: LANE_PHASE_CUTOFF_MIN }),
      data: bp.lane,
    },
    {
      key: 'mid',
      label: t('threats.profile.phaseMid', { from: LANE_PHASE_CUTOFF_MIN, to: MID_PHASE_CUTOFF_MIN }),
      data: bp.mid,
    },
    {
      key: 'late',
      label: t('threats.profile.phaseLate', { from: MID_PHASE_CUTOFF_MIN }),
      data: bp.late,
    },
  ]
    .filter(row => row.data.total > 0)
    .map(row => ({
      ...row,
      segments: buildDamageSegments(row.data.bulletPct, row.data.spiritPct, row.data.meleePct),
    }))
})

function sourceTypeLabel(type: 'bullet' | 'spirit' | 'melee'): string {
  if (type === 'bullet')
    return 'Bullet'
  if (type === 'spirit')
    return 'Spirit'
  return 'Melee'
}
</script>

<template>
  <UiPanel
    :title="t('threats.profile.title')"
    :caption="t('threats.profile.caption')"
    :heading-id="headingId"
  >
    <!-- Incoming damage bar -->
    <div class="threat-damage">
      <div class="threat-damage__head">
        <span class="threat-damage__label">
          {{ t('threats.profile.incomingTitle') }}
          <span v-if="threat.incomingDamage.mitigated" class="threat-damage__note">
            {{ t('threats.profile.incomingMitigated', { amount: formatNumber(threat.incomingDamage.mitigated.total) }) }}
          </span>
        </span>
        <span class="threat-damage__total">
          {{ t('threats.profile.incomingTotal', { amount: formatNumber(threat.incomingDamage.total) }) }}
        </span>
      </div>

      <UiMeter
        :segments="totalDamageSegments"
        height="md"
        striped
        :aria-label="t('threats.profile.incomingMeterAria', { bullet: threat.incomingDamage.bulletPct, spirit: threat.incomingDamage.spiritPct, melee: threat.incomingDamage.meleePct })"
      />

      <dl class="threat-damage__legend">
        <div class="threat-damage__legend-item">
          <dt>
            <CategoryIcon name="bulletDamage" :size="14" />
            Bullet
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.bulletPct }}%</strong>
            <span>({{ formatNumber(threat.incomingDamage.bullet) }})</span>
          </dd>
        </div>

        <div class="threat-damage__legend-item">
          <dt>
            <CategoryIcon name="spiritDamage" :size="14" />
            Spirit
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.spiritPct }}%</strong>
            <span>({{ formatNumber(threat.incomingDamage.spirit) }})</span>
          </dd>
        </div>

        <div class="threat-damage__legend-item">
          <dt>
            <CategoryIcon name="meleeDamage" :size="14" />
            Melee
          </dt>
          <dd>
            <strong>{{ threat.incomingDamage.meleePct }}%</strong>
            <span>({{ formatNumber(threat.incomingDamage.melee) }})</span>
          </dd>
        </div>

        <div v-if="threat.incomingDamage.lethal" class="threat-damage__legend-item threat-damage__legend-item--lethal">
          <dt>{{ t('threats.profile.lethalDamage') }}</dt>
          <dd>
            {{ threat.incomingDamage.lethal.bulletPct }}% Bullet /
            {{ threat.incomingDamage.lethal.spiritPct }}% Spirit
          </dd>
        </div>
      </dl>
    </div>

    <!-- Phase breakdown -->
    <div v-if="phaseRows.length > 0" class="threat-phases">
      <div v-for="phase in phaseRows" :key="phase.key" class="threat-phase">
        <div class="threat-phase__head">
          <span class="threat-phase__title">{{ phase.label }}</span>
          <span class="threat-phase__total">{{ formatNumber(phase.data.total) }}</span>
        </div>
        <UiMeter
          :segments="phase.segments"
          height="xs"
          striped
          :aria-label="`${phase.label}: Bullet ${phase.data.bulletPct}%, Spirit ${phase.data.spiritPct}%, Melee ${phase.data.meleePct}%`"
        />
        <div class="threat-phase__pcts">
          <span>Bullet {{ phase.data.bulletPct }}%</span>
          <span>Spirit {{ phase.data.spiritPct }}%</span>
          <span v-if="phase.data.meleePct > 0">Melee {{ phase.data.meleePct }}%</span>
        </div>
      </div>
    </div>

    <!-- 4 Stamped Threat Metric Cards -->
    <dl class="threat-grid">
      <div class="threat-metric" :class="`threat-metric--${threat.severities.spiritThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="spiritResist" :size="16" />
          {{ t('threats.profile.spiritThreat') }}
        </dt>
        <dd class="threat-metric__value">
          {{ threat.incomingDamage.spiritPct }}%
        </dd>
        <dd class="threat-metric__meta">
          <UiBadge
            :variant="threat.severities.spiritThreat === 'high' ? 'stamp' : 'tag'"
            :tone="severityToBadgeTone(threat.severities.spiritThreat)"
          >
            {{ formatSeverityLabel(threat.severities.spiritThreat) }}
          </UiBadge>
          <span v-if="threat.incomingDamage.mitigated" class="threat-metric__hint">
            {{ t('threats.profile.blockedAmount', { amount: formatNumber(threat.incomingDamage.mitigated.spirit) }) }}
          </span>
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.bulletThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="bulletResist" :size="16" />
          {{ t('threats.profile.bulletThreat') }}
        </dt>
        <dd class="threat-metric__value">
          {{ threat.incomingDamage.bulletPct }}%
        </dd>
        <dd class="threat-metric__meta">
          <UiBadge
            :variant="threat.severities.bulletThreat === 'high' ? 'stamp' : 'tag'"
            :tone="severityToBadgeTone(threat.severities.bulletThreat)"
          >
            {{ formatSeverityLabel(threat.severities.bulletThreat) }}
          </UiBadge>
          <span v-if="threat.incomingDamage.mitigated" class="threat-metric__hint">
            {{ t('threats.profile.blockedAmount', { amount: formatNumber(threat.incomingDamage.mitigated.bullet) }) }}
          </span>
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.healThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="heal" :size="16" />
          {{ t('threats.profile.enemySustain') }}
        </dt>
        <dd class="threat-metric__value">
          {{ formatNumber(threat.enemyHealingPerMin) }}<span>{{ t('units.hpPerMin') }}</span>
        </dd>
        <dd class="threat-metric__meta">
          <UiBadge
            :variant="threat.severities.healThreat === 'high' ? 'stamp' : 'tag'"
            :tone="severityToBadgeTone(threat.severities.healThreat)"
          >
            {{ formatSeverityLabel(threat.severities.healThreat) }}
          </UiBadge>
          <span class="threat-metric__hint">
            {{ t('threats.profile.slotsShort', { count: threat.enemySustainItemCount }) }}
            <template v-if="threat.enemyHealingDetails">
              {{ t('threats.profile.sustainToDamageRatio', { pct: threat.enemyHealingDetails.sustainToDamageRatioPct }) }}
            </template>
          </span>
        </dd>
        <dd
          v-if="threat.enemyHealingDetails && threat.enemyHealingDetails.allyAntiHealCoveragePct > 0"
          class="threat-metric__sub"
        >
          {{ t('threats.profile.allyAntiHeal', { pct: threat.enemyHealingDetails.allyAntiHealCoveragePct }) }}
        </dd>
      </div>

      <div class="threat-metric" :class="`threat-metric--${threat.severities.ccThreat}`">
        <dt class="threat-metric__label">
          <CategoryIcon name="stun" :size="16" />
          {{ t('threats.profile.ccTitle') }}
        </dt>
        <dd class="threat-metric__value">
          {{ threat.enemyCcSeconds.hardCc }}<span>{{ t('threats.profile.secondsUnit') }}</span>
        </dd>
        <dd class="threat-metric__meta">
          <UiBadge
            :variant="threat.severities.ccThreat === 'high' ? 'stamp' : 'tag'"
            :tone="severityToBadgeTone(threat.severities.ccThreat)"
          >
            {{ formatSeverityLabel(threat.severities.ccThreat) }}
          </UiBadge>
          <span class="threat-metric__hint">
            <template v-if="threat.enemyCcSeconds.hardCcPerMin !== undefined">
              {{ t('threats.profile.secondsPerMin', { val: threat.enemyCcSeconds.hardCcPerMin }) }}
            </template>
            {{ t('threats.profile.slowSeconds', { val: threat.enemyCcSeconds.slow }) }}
          </span>
        </dd>
      </div>
    </dl>

    <!-- Top-5 Incoming Damage Sources -->
    <div v-if="threat.incomingDamage.topSources && threat.incomingDamage.topSources.length > 0" class="threat-sources">
      <h3 class="threat-sources__heading">
        {{ t('threats.profile.topSourcesHeading') }}
      </h3>
      <ul class="threat-sources__list">
        <li
          v-for="src in threat.incomingDamage.topSources"
          :key="`${src.dealerSlot}-${src.sourceName}`"
          class="threat-sources__item"
          :class="`threat-sources__item--${src.damageType}`"
        >
          <div class="threat-sources__info">
            <span class="threat-sources__hero">{{ src.heroName }}</span>
            <span class="threat-sources__name" :title="src.label">{{ src.label }}</span>
          </div>
          <div class="threat-sources__nums">
            <UiBadge variant="tag" tone="neutral">
              {{ sourceTypeLabel(src.damageType) }}
            </UiBadge>
            <strong class="threat-sources__dmg">{{ formatNumber(src.damage) }}</strong>
            <span v-if="src.lethalDamage > 0" class="threat-sources__lethal">
              {{ t('threats.profile.lethalShort', { amount: formatNumber(src.lethalDamage) }) }}
            </span>
          </div>
        </li>
      </ul>
    </div>

    <!-- Context strip -->
    <dl class="threat-foot">
      <UiStat
        :label="t('threats.profile.enemyBulletArmor')"
        :value="threat.enemyDefenses.weightedBulletResistPct !== undefined
          ? `~${threat.enemyDefenses.weightedBulletResistPct}%`
          : t('threats.profile.slotsShort', { count: threat.enemyDefenses.bulletResistItems })"
        :sub="threat.enemyDefenses.weightedBulletResistPct !== undefined
          ? `(${t('threats.profile.slotsShort', { count: threat.enemyDefenses.bulletResistItems })})`
          : undefined"
        size="sm"
      />
      <UiStat
        :label="t('threats.profile.enemySpiritArmor')"
        :value="threat.enemyDefenses.weightedSpiritResistPct !== undefined
          ? `~${threat.enemyDefenses.weightedSpiritResistPct}%`
          : t('threats.profile.slotsShort', { count: threat.enemyDefenses.spiritResistItems })"
        :sub="threat.enemyDefenses.weightedSpiritResistPct !== undefined
          ? `(${t('threats.profile.slotsShort', { count: threat.enemyDefenses.spiritResistItems })})`
          : undefined"
        size="sm"
      />
      <UiStat
        v-if="threat.playerCombatEhp"
        :label="t('threats.profile.finalEhp')"
        :hint="t('threats.profile.finalEhpHint')"
        :value="formatNumber(threat.playerCombatEhp.weightedEhp)"
        :sub="`(${Math.round(threat.playerCombatEhp.bulletResistPct)}% Bullet / ${Math.round(threat.playerCombatEhp.spiritResistPct)}% Spirit)`"
        tone="soul"
        size="sm"
      />
      <UiStat :label="t('threats.profile.mobilityThreats')" :value="threat.enemyMobilityThreats" size="sm" />
      <UiStat :label="t('threats.profile.economy')" :value="economyLabel" size="sm" />
      <UiStat :label="t('threats.profile.focusPressure')" :value="`${threat.context.focusPressure}x`" size="sm" />
      <UiStat v-if="laneOpponentsLabel" :label="t('threats.profile.lane')" :value="laneOpponentsLabel" size="sm" />
      <UiStat
        :label="t('threats.profile.allyDamage')"
        :value="`${threat.context.allyDamageSplit.bulletPct}% Bullet / ${threat.context.allyDamageSplit.spiritPct}% Spirit`"
        size="sm"
      />
    </dl>
  </UiPanel>
</template>

<style lang="scss" scoped>
.threat-damage {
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
    font-weight: 600;
    color: var(--color-text-muted);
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
      color: var(--color-danger-text);
    }

    dt {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
      font-weight: 600;
    }

    dd {
      @include tabular-nums;

      color: var(--color-text-primary);

      span {
        margin-left: var(--space-2xs);
        color: var(--color-text-muted);
      }
    }
  }
}

.threat-phases {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-xs);

  @container (min-width: 560px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.threat-phase {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-xs);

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

  @container (min-width: 780px) {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.threat-metric {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-top-width: 4px;
  border-radius: var(--radius-xs);

  &--high {
    border-top-color: var(--color-status-danger);
  }

  &--medium {
    border-top-color: var(--color-border-brass);
  }

  &--low {
    border-top-color: var(--color-vitality);
  }

  &__label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__value {
    @include tabular-nums;

    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: 700;
    line-height: 1.05;
    color: var(--color-text-primary);

    span {
      font-family: var(--font-sans);
      font-size: var(--text-2xs);
      font-weight: 500;
      color: var(--color-text-muted);
      margin-left: var(--space-3xs);
    }
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
  }

  &__hint {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__sub {
    @include tabular-nums;

    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-soul-text);
  }
}

.threat-sources {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__heading {
    @include eyebrow-label;
  }

  &__list {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-xs);

    @container (min-width: 660px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  &__item {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2xs);
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-default);
    border-left-width: 4px;
    border-radius: var(--radius-xs);

    @container (min-width: 480px) {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-sm);
    }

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
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__name {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-primary);

    @include truncate;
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
    font-weight: 600;
    color: var(--color-danger-text);
  }
}

.threat-foot {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-sm) var(--space-md);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);

  @container (min-width: 780px) {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
