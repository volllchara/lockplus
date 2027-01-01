<script setup lang="ts">
import type { MatchCoachingReport } from '~~/shared/types/deadlock'
import { ChevronDown, ChevronUp, Coins, Compass, Crosshair, Flame, Info, Sparkles, Swords, Target } from '@lucide/vue'
import {
  BURST_DEATH_WARN_COUNT,
  FALLOFF_MAX_WARN_PCT,
  UNSPENT_AP_WARN,
} from '~~/shared/constants/analysis-thresholds'
import { formatDuration, formatNumber, formatSoulsExact } from '~/utils/formatters'

const props = defineProps<{
  coaching: MatchCoachingReport
  heroName: string
}>()

const { t } = useI18n()

type CoachingSectionKey = 'laning' | 'abilities' | 'combat' | 'economy' | 'positioning'

function scoreBadgeTone(score: number): 'good' | 'warn' | 'danger' {
  if (score >= 75)
    return 'good'
  if (score >= 55)
    return 'warn'
  return 'danger'
}

const showAbilitiesPanel = computed(() => {
  if (!props.coaching.isBrawlMode)
    return true
  const ab = props.coaching.abilities
  return Boolean(
    (ab.imbueAudits && ab.imbueAudits.length > 0)
    || (ab.avgUnspentAp !== null && ab.avgUnspentAp >= UNSPENT_AP_WARN),
  )
})

function buildDefaultExpanded(report: MatchCoachingReport): Record<CoachingSectionKey, boolean> {
  const actionDims = new Set(report.topActions.map(a => a.dimension))
  const shouldOpen = (key: CoachingSectionKey, score: number) =>
    score < 70 || actionDims.has(key)

  const state: Record<CoachingSectionKey, boolean> = {
    laning: !report.isBrawlMode && shouldOpen('laning', report.scores.laning),
    abilities: !report.isBrawlMode && shouldOpen('abilities', report.scores.abilities),
    combat: shouldOpen('combat', report.scores.combat),
    economy: shouldOpen('economy', report.scores.economy),
    positioning: shouldOpen('positioning', report.scores.positioning),
  }

  // Ensure at least one detailed section is open (the lowest-scoring active dimension)
  const anyOpen = Object.values(state).some(Boolean)
  if (!anyOpen) {
    const candidates: Array<{ key: CoachingSectionKey, score: number }> = [
      { key: 'economy', score: report.scores.economy },
      { key: 'combat', score: report.scores.combat },
      { key: 'positioning', score: report.scores.positioning },
    ]
    if (!report.isBrawlMode) {
      candidates.push(
        { key: 'laning', score: report.scores.laning },
        { key: 'abilities', score: report.scores.abilities },
      )
    }
    candidates.sort((a, b) => a.score - b.score)
    if (candidates[0])
      state[candidates[0].key] = true
  }
  return state
}

const expanded = ref<Record<CoachingSectionKey, boolean>>(buildDefaultExpanded(props.coaching))

watch(
  () => props.coaching,
  (next) => {
    expanded.value = buildDefaultExpanded(next)
  },
)

function toggleSection(key: CoachingSectionKey) {
  expanded.value[key] = !expanded.value[key]
}

const laningVerdictMeta = computed(() => {
  const v = props.coaching.laning.verdict
  if (v === 'won') {
    return {
      label: t('coaching.overview.laning.won'),
      tone: 'good' as const,
    }
  }
  if (v === 'lost') {
    return {
      label: t('coaching.overview.laning.lost'),
      tone: 'danger' as const,
    }
  }
  return {
    label: t('coaching.overview.laning.even'),
    tone: 'warn' as const,
  }
})

const guardianOutcomeText = computed(() => {
  const { guardianOutcome, guardianEventTimeS } = props.coaching.laning
  const timePart = guardianEventTimeS
    ? ` (${formatDuration(guardianEventTimeS)})`
    : ''
  if (guardianOutcome === 'destroyed_first')
    return t('coaching.overview.laning.guardianDestroyedFirst', { time: timePart })
  if (guardianOutcome === 'lost_first')
    return t('coaching.overview.laning.guardianLostFirst', { time: timePart })
  if (guardianOutcome === 'intact')
    return t('coaching.overview.laning.guardianIntact')
  return null
})

const topSourceDeficits = computed(() =>
  (props.coaching.economy.sourceDiagnoses ?? [])
    .filter(d => Math.abs(d.diff) >= 600)
    .slice(0, 3),
)

const accuracyMeta = computed(() => {
  const p = props.coaching.combat.accuracyPercentile
  if (p === null)
    return null
  if (p >= 75) {
    const topPct = Math.max(1, 100 - p)
    return {
      label: t('coaching.overview.combat.accuracyTop', { pct: topPct }),
      tone: 'good' as const,
      hint: t('coaching.overview.combat.accuracyHintHigher', { pct: p }),
    }
  }
  if (p >= 40) {
    return {
      label: t('coaching.overview.combat.accuracyBetter', { pct: p }),
      tone: 'neutral' as const,
      hint: t('coaching.overview.combat.accuracyHintHigher', { pct: p }),
    }
  }
  const belowPct = Math.max(1, 100 - p)
  return {
    label: t('coaching.overview.combat.accuracyBelow', { pct: belowPct }),
    tone: 'warn' as const,
    hint: t('coaching.overview.combat.accuracyHintLower', { belowPct, pct: p }),
  }
})

const economyPaceMeta = computed(() => {
  const z = props.coaching.economy.netWorthZScore
  if (z === null)
    return null
  const sign = z >= 0
    ? '+'
    : ''
  const signedZ = `${sign}${z}σ`
  const hint = t('coaching.overview.economy.paceHint', { z: signedZ })
  if (z >= 1) {
    return {
      label: t('coaching.overview.economy.paceWayAbove'),
      tone: 'good' as const,
      hint,
    }
  }
  if (z >= 0.35) {
    return {
      label: t('coaching.overview.economy.paceAbove'),
      tone: 'good' as const,
      hint,
    }
  }
  if (z > -0.35) {
    return {
      label: t('coaching.overview.economy.paceNormal'),
      tone: 'neutral' as const,
      hint,
    }
  }
  if (z > -1) {
    return {
      label: t('coaching.overview.economy.paceBelow'),
      tone: 'warn' as const,
      hint,
    }
  }
  return {
    label: t('coaching.overview.economy.paceWayBelow'),
    tone: 'danger' as const,
    hint,
  }
})
</script>

<template>
  <div class="coaching-overview">
    <!-- Top-3 Prioritized Action Plan -->
    <UiPanel
      :title="t('coaching.overview.planTitle')"
      :subtitle="t('coaching.overview.planSubtitle')"
      :caption="t('coaching.overview.planCaption')"
      heading-id="coaching-actions-heading"
      tone="accent"
    >
      <template #actions>
        <UiBadge variant="tag" :tone="scoreBadgeTone(coaching.scores.overall)">
          {{ t('coaching.overview.gameIndex', { score: coaching.scores.overall }) }}
        </UiBadge>
        <UiBadge v-if="coaching.isBrawlMode" variant="tag" tone="neutral">
          Street Brawl
        </UiBadge>
        <UiBadge v-if="coaching.playerBaseline" variant="tag" tone="neutral">
          {{ t('coaching.overview.profileBadge', { matches: coaching.playerBaseline.matchesPlayed, wr: coaching.playerBaseline.winRatePct }) }}
        </UiBadge>
      </template>
      <CoachingActionList :actions="coaching.topActions" />
    </UiPanel>

    <!-- Deep-Dive Coaching Panels with Progressive Disclosure -->
    <div class="coaching-grid">
      <!-- 1. Laning (0-9m, hidden in Street Brawl) -->
      <UiPanel
        v-if="!coaching.isBrawlMode"
        :title="t('coaching.overview.laning.title')"
        :caption="t('coaching.overview.laning.caption')"
        heading-id="coaching-laning-heading"
      >
        <template #actions>
          <UiBadge variant="tag" :tone="scoreBadgeTone(coaching.scores.laning)">
            {{ coaching.scores.laning }}/100
          </UiBadge>
          <UiBadge v-if="coaching.laning.laneSwapped" variant="tag" tone="neutral">
            {{ t('coaching.overview.laning.swapped') }}
          </UiBadge>
          <UiBadge
            :variant="laningVerdictMeta.tone === 'danger' ? 'stamp' : 'tag'"
            :tone="laningVerdictMeta.tone"
          >
            {{ laningVerdictMeta.label }}
          </UiBadge>
          <UiButton
            variant="ghost"
            size="sm"
            :aria-expanded="expanded.laning"
            aria-controls="coaching-laning-body"
            @click="toggleSection('laning')"
          >
            {{ expanded.laning ? t('coaching.overview.collapse') : t('coaching.overview.details') }}
            <ChevronUp v-if="expanded.laning" :size="13" aria-hidden="true" />
            <ChevronDown v-else :size="13" aria-hidden="true" />
          </UiButton>
        </template>

        <p class="coaching-dim-summary">
          <Swords :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.laning.summary }}
        </p>

        <dl v-if="expanded.laning" id="coaching-laning-body" class="coaching-dim-kpis">
          <UiStat :label="t('coaching.overview.laning.lane')" :value="coaching.laning.laneName" boxed />
          <UiStat
            v-if="coaching.laning.netWorthAt9m !== null"
            :label="t('coaching.overview.laning.soulsAt9m')"
            boxed
          >
            {{ formatSoulsExact(coaching.laning.netWorthAt9m) }}
            <span
              v-if="coaching.laning.laneDiffAt9m !== null"
              class="coaching-dim-delta"
              :class="coaching.laning.laneDiffAt9m >= 0 ? 'coaching-dim-delta--pos' : 'coaching-dim-delta--neg'"
            >
              ({{ coaching.laning.laneDiffAt9m >= 0 ? '+' : '' }}{{ formatNumber(coaching.laning.laneDiffAt9m) }})
            </span>
          </UiStat>
          <UiStat
            v-if="coaching.laning.laneGoldAt9m !== null && coaching.laning.laneGoldAt9m !== undefined"
            :label="t('coaching.overview.laning.waveSouls')"
            :value="formatSoulsExact(coaching.laning.laneGoldAt9m)"
            :sub="coaching.laning.benchLaneGoldAt9m ? `/ ${formatSoulsExact(coaching.laning.benchLaneGoldAt9m)}` : undefined"
            boxed
          />
          <UiStat
            v-if="coaching.laning.creepKillsAt9m !== null"
            :label="t('coaching.overview.laning.creeps09')"
            :value="coaching.laning.creepKillsAt9m"
            :sub="coaching.laning.benchCreepKillsAt9m !== null && coaching.laning.benchCreepKillsAt9m !== undefined ? t('coaching.overview.normShort', { value: coaching.laning.benchCreepKillsAt9m }) : undefined"
            boxed
          />
          <UiStat
            v-if="coaching.laning.deniesAt9m !== null"
            :label="t('coaching.overview.laning.denies09')"
            :value="coaching.laning.deniesAt9m"
            boxed
          />
          <UiStat :label="t('coaching.overview.laning.earlyDeaths')" :value="coaching.laning.earlyDeaths" boxed />
          <UiStat
            v-if="guardianOutcomeText"
            :label="t('coaching.overview.laning.laneGuardian')"
            :value="guardianOutcomeText"
            boxed
          />
          <UiStat
            v-if="coaching.laning.benchNetWorthAt9m !== null"
            :label="t('coaching.overview.laning.rankNorm9m')"
            :value="formatSoulsExact(coaching.laning.benchNetWorthAt9m)"
            boxed
          />
        </dl>
      </UiPanel>

      <!-- 2. Ability Upgrade Order & Imbue -->
      <UiPanel
        v-if="showAbilitiesPanel"
        :class="{ 'coaching-grid__wide': coaching.isBrawlMode }"
        :title="t('coaching.overview.abilities.title')"
        :caption="t('coaching.overview.abilities.caption')"
        heading-id="coaching-abilities-heading"
      >
        <template #actions>
          <UiBadge v-if="!coaching.isBrawlMode" variant="tag" :tone="scoreBadgeTone(coaching.scores.abilities)">
            {{ coaching.scores.abilities }}/100
          </UiBadge>
          <UiBadge
            v-if="coaching.abilities.avgUnspentAp !== null && coaching.abilities.avgUnspentAp >= UNSPENT_AP_WARN"
            variant="tag"
            tone="warn"
          >
            {{ t('coaching.overview.abilities.unspentAp', { ap: coaching.abilities.avgUnspentAp }) }}
          </UiBadge>
          <UiBadge v-else-if="!coaching.usedAbilityStats" variant="tag" tone="neutral">
            {{ t('coaching.overview.abilities.noMetaStats') }}
          </UiBadge>
          <UiButton
            variant="ghost"
            size="sm"
            :aria-expanded="expanded.abilities"
            aria-controls="coaching-abilities-body"
            @click="toggleSection('abilities')"
          >
            {{ expanded.abilities ? t('coaching.overview.collapse') : t('coaching.overview.details') }}
            <ChevronUp v-if="expanded.abilities" :size="13" aria-hidden="true" />
            <ChevronDown v-else :size="13" aria-hidden="true" />
          </UiButton>
        </template>

        <p class="coaching-dim-summary">
          <Sparkles :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.abilities.summary }}
        </p>

        <div v-if="expanded.abilities" id="coaching-abilities-body" class="coaching-dim-body">
          <div v-if="coaching.abilities.unlockOrder.length > 0" class="coaching-unlock-strip">
            <span class="coaching-unlock-strip__label">{{ t('coaching.overview.abilities.unlockOrder') }}</span>
            <ol class="coaching-unlock-strip__list">
              <li v-for="(ab, i) in coaching.abilities.unlockOrder" :key="ab.abilityId" class="coaching-unlock-chip">
                <span class="coaching-unlock-chip__idx">{{ i + 1 }}</span>
                <span v-if="ab.image" class="coaching-unlock-chip__well">
                  <img
                    :src="ab.image"
                    alt=""
                    aria-hidden="true"
                    width="18"
                    height="18"
                    loading="lazy"
                  >
                </span>
                <span>{{ ab.name }}</span>
              </li>
            </ol>
          </div>

          <ul v-if="coaching.abilities.maxFirstRankings.length > 0" class="coaching-ability-bars">
            <li
              v-for="row in coaching.abilities.maxFirstRankings"
              :key="row.abilityId"
              class="coaching-ability-row"
              :class="{ 'coaching-ability-row--picked': row.isPlayerChoice }"
            >
              <div class="coaching-ability-row__head">
                <span class="coaching-ability-row__name">
                  {{ row.name }}
                  <UiBadge v-if="row.isPlayerChoice" variant="tag" tone="accent">{{ t('coaching.overview.abilities.yourChoice') }}</UiBadge>
                </span>
                <span class="coaching-ability-row__meta">
                  <strong>{{ row.winRatePct }}% WR</strong> · {{ t('coaching.overview.abilities.pickPct', { pct: row.pickPct }) }}
                </span>
              </div>
              <UiMeter
                :value="Math.min(100, Math.max(12, (row.winRatePct - 35) * 3.2))"
                tone="spirit"
                height="xs"
                striped
              />
            </li>
          </ul>

          <div v-if="coaching.abilities.imbueAudits && coaching.abilities.imbueAudits.length > 0" class="coaching-imbue-list">
            <span class="coaching-unlock-strip__label">{{ t('coaching.overview.abilities.imbueAudit') }}</span>
            <ul class="coaching-imbue-list__items">
              <li v-for="audit in coaching.abilities.imbueAudits" :key="audit.itemId" class="coaching-imbue-row">
                <strong>{{ audit.itemName }}</strong>
                <span>{{ audit.playerAbilityName }} -> {{ audit.bestAbilityName }}</span>
                <UiBadge v-if="audit.wrGapPct > 0" variant="tag" tone="warn">
                  +{{ audit.wrGapPct }}% WR
                </UiBadge>
              </li>
            </ul>
          </div>
        </div>
      </UiPanel>

      <!-- 3. Combat & Objectives -->
      <UiPanel
        class="coaching-grid__wide"
        :title="t('coaching.overview.combat.title')"
        :caption="t('coaching.overview.combat.caption')"
        heading-id="coaching-combat-heading"
      >
        <template #actions>
          <UiBadge variant="tag" :tone="scoreBadgeTone(coaching.scores.combat)">
            {{ coaching.scores.combat }}/100
          </UiBadge>
          <span v-if="accuracyMeta" class="coaching-badge-hint">
            <UiBadge variant="tag" :tone="accuracyMeta.tone">
              {{ accuracyMeta.label }}
            </UiBadge>
            <UiPopover :label="t('coaching.overview.combat.accuracyPopoverAria')" size="sm">
              <template #trigger>
                <Info :size="13" :stroke-width="2" aria-hidden="true" />
              </template>
              <p class="coaching-badge-hint__text">
                {{ accuracyMeta.hint }}
              </p>
            </UiPopover>
          </span>
          <UiBadge v-if="coaching.combat.midBossStolenByEnemy > 0" variant="stamp" tone="danger">
            {{ t('coaching.overview.combat.midBossStolen') }}
          </UiBadge>
          <UiButton
            variant="ghost"
            size="sm"
            :aria-expanded="expanded.combat"
            aria-controls="coaching-combat-body"
            @click="toggleSection('combat')"
          >
            {{ expanded.combat ? t('coaching.overview.collapse') : t('coaching.overview.details') }}
            <ChevronUp v-if="expanded.combat" :size="13" aria-hidden="true" />
            <ChevronDown v-else :size="13" aria-hidden="true" />
          </UiButton>
        </template>

        <p class="coaching-dim-summary">
          <Target :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.combat.summary }}
        </p>

        <dl v-if="expanded.combat" id="coaching-combat-body" class="coaching-dim-kpis coaching-dim-kpis--combat">
          <UiStat
            :label="t('coaching.overview.combat.heroDamage')"
            :value="formatNumber(coaching.combat.playerDamage)"
            :sub="coaching.combat.benchPlayerDamage ? t('coaching.overview.teamShareShort', { bench: formatNumber(coaching.combat.benchPlayerDamage), pct: coaching.combat.damageSharePct }) : t('coaching.overview.teamShareFull', { pct: coaching.combat.damageSharePct })"
            boxed
          />
          <UiStat
            v-if="!coaching.isBrawlMode"
            :label="t('coaching.overview.combat.objectiveDamage')"
            :value="formatNumber(coaching.combat.bossDamage)"
            :sub="coaching.combat.benchBossDamage ? t('coaching.overview.normShort', { value: formatNumber(coaching.combat.benchBossDamage) }) : t('coaching.overview.teamShareFull', { pct: coaching.combat.bossDamageSharePct })"
            boxed
          />
          <UiStat
            :label="t('coaching.overview.combat.killParticipation')"
            :value="`${coaching.combat.killParticipationPct}%`"
            :sub="t('coaching.overview.combat.damagePerSoul', { value: coaching.combat.damagePerSoul })"
            boxed
          />
          <UiStat
            v-if="coaching.combat.heroHitRatePct !== null"
            :label="t('coaching.overview.combat.accuracyCrit')"
            boxed
          >
            <span class="coaching-dim-inline-val">
              <Crosshair :size="12" aria-hidden="true" />
              <span>
                {{ coaching.combat.heroHitRatePct }}%<template v-if="coaching.combat.headshotRatePct !== null"> / {{ coaching.combat.headshotRatePct }}% HS</template>
              </span>
            </span>
          </UiStat>
          <UiStat
            v-if="coaching.combat.falloffApplicable && coaching.combat.maxFalloffPct !== null"
            :label="t('coaching.overview.combat.longRange')"
            :value="`${coaching.combat.maxFalloffPct}%`"
            :sub="coaching.combat.maxFalloffPct >= FALLOFF_MAX_WARN_PCT ? t('coaching.overview.combat.tooFar') : t('coaching.overview.combat.normalRange')"
            boxed
          />
          <UiStat
            v-if="coaching.combat.parrySuccess + coaching.combat.parryMiss > 0"
            :label="t('coaching.overview.combat.parries')"
            boxed
          >
            <span class="coaching-dim-inline-val">
              <Flame :size="12" aria-hidden="true" />
              <span>{{ t('coaching.overview.combat.parriesValue', { success: coaching.combat.parrySuccess, miss: coaching.combat.parryMiss }) }}</span>
            </span>
          </UiStat>
          <UiStat
            v-if="!coaching.isBrawlMode && (coaching.combat.midBossKillsAlly + coaching.combat.midBossKillsEnemy > 0)"
            :label="t('coaching.overview.combat.midBoss')"
            :value="`${coaching.combat.midBossKillsAlly} : ${coaching.combat.midBossKillsEnemy}`"
            :sub="coaching.combat.midBossStolenByEnemy > 0 ? t('coaching.overview.combat.midBossStolenSub') : t('coaching.overview.combat.midBossRatioSub')"
            boxed
          />
        </dl>
      </UiPanel>

      <!-- 4. Economy & Tempo -->
      <UiPanel
        class="coaching-grid__wide"
        :title="t('coaching.overview.economy.title')"
        :caption="t('coaching.overview.economy.caption')"
        heading-id="coaching-economy-heading"
      >
        <template #actions>
          <UiBadge variant="tag" :tone="scoreBadgeTone(coaching.scores.economy)">
            {{ coaching.scores.economy }}/100
          </UiBadge>
          <span v-if="economyPaceMeta" class="coaching-badge-hint">
            <UiBadge
              :variant="economyPaceMeta.tone === 'danger' ? 'stamp' : 'tag'"
              :tone="economyPaceMeta.tone"
            >
              {{ economyPaceMeta.label }}
            </UiBadge>
            <UiPopover :label="t('coaching.overview.economy.pacePopoverAria')" size="sm">
              <template #trigger>
                <Info :size="13" :stroke-width="2" aria-hidden="true" />
              </template>
              <p class="coaching-badge-hint__text">
                {{ economyPaceMeta.hint }}
              </p>
            </UiPopover>
          </span>
          <UiBadge v-else-if="!coaching.usedPerformanceCurve" variant="tag" tone="neutral">
            {{ t('coaching.overview.economy.noRankNorm') }}
          </UiBadge>
          <UiButton
            variant="ghost"
            size="sm"
            :aria-expanded="expanded.economy"
            aria-controls="coaching-economy-body"
            @click="toggleSection('economy')"
          >
            {{ expanded.economy ? t('coaching.overview.collapse') : t('coaching.overview.details') }}
            <ChevronUp v-if="expanded.economy" :size="13" aria-hidden="true" />
            <ChevronDown v-else :size="13" aria-hidden="true" />
          </UiButton>
        </template>

        <p class="coaching-dim-summary">
          <Coins :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.economy.summary }}
        </p>

        <div v-if="expanded.economy" id="coaching-economy-body" class="coaching-dim-body">
          <CoachingEconomyChart :economy="coaching.economy" :hero-name="heroName" />

          <ul v-if="topSourceDeficits.length > 0" class="coaching-source-diffs" :aria-label="t('coaching.overview.economy.sourceDiffsAria')">
            <li v-for="src in topSourceDeficits" :key="src.source" class="coaching-source-diff">
              <span>{{ src.label }}</span>
              <strong
                class="coaching-dim-delta"
                :class="src.diff >= 0 ? 'coaching-dim-delta--pos' : 'coaching-dim-delta--neg'"
              >
                {{ src.diff >= 0 ? '+' : '' }}{{ formatNumber(src.diff) }}
              </strong>
            </li>
          </ul>

          <dl class="coaching-dim-kpis coaching-dim-kpis--economy">
            <UiStat
              :label="t('coaching.overview.economy.soulsPerMin')"
              :value="formatNumber(coaching.economy.soulsPerMin)"
              :sub="coaching.economy.benchSoulsPerMin ? `/ ${formatNumber(coaching.economy.benchSoulsPerMin)}` : undefined"
              boxed
            />
            <UiStat
              v-if="coaching.economy.avgUnspentSouls !== null"
              :label="t('coaching.overview.economy.unspentAvg')"
              :value="formatNumber(coaching.economy.avgUnspentSouls)"
              :sub="coaching.economy.lobbyAvgUnspentSouls !== null ? `/ ${formatNumber(coaching.economy.lobbyAvgUnspentSouls)}` : undefined"
              boxed
            />
            <UiStat
              v-if="!coaching.isBrawlMode"
              :label="t('coaching.overview.economy.permanentBuffs')"
              :value="coaching.economy.permanentBuffsCount"
              :sub="coaching.economy.benchPermanentBuffs !== null ? t('coaching.overview.normShort', { value: coaching.economy.benchPermanentBuffs }) : undefined"
              boxed
            />
            <UiStat
              v-if="(coaching.economy.itemChurnLostSouls ?? 0) > 0"
              :label="t('coaching.overview.economy.sellLosses')"
              :value="`-${formatNumber(coaching.economy.itemChurnLostSouls!)}`"
              :sub="t('coaching.overview.economy.slotsShort', { count: coaching.economy.itemChurnSoldCount })"
              boxed
            />
          </dl>
        </div>
      </UiPanel>

      <!-- 5. Positioning & Deaths Map -->
      <UiPanel
        class="coaching-grid__wide"
        :title="t('coaching.overview.positioning.title')"
        :caption="t('coaching.overview.positioning.caption')"
        heading-id="coaching-pos-heading"
      >
        <template #actions>
          <UiBadge variant="tag" :tone="scoreBadgeTone(coaching.scores.positioning)">
            {{ coaching.scores.positioning }}/100
          </UiBadge>
          <UiBadge v-if="(coaching.positioning.deathsBeforeEnemyMidBoss ?? 0) > 0" variant="stamp" tone="danger">
            {{ t('coaching.overview.positioning.beforeMidBoss', { count: coaching.positioning.deathsBeforeEnemyMidBoss }) }}
          </UiBadge>
          <UiBadge
            :variant="coaching.positioning.burstDeaths >= BURST_DEATH_WARN_COUNT ? 'stamp' : 'tag'"
            :tone="coaching.positioning.burstDeaths >= BURST_DEATH_WARN_COUNT ? 'danger' : 'neutral'"
          >
            {{ t('coaching.overview.positioning.burstDeaths', { count: coaching.positioning.burstDeaths }) }}
          </UiBadge>
          <UiButton
            variant="ghost"
            size="sm"
            :aria-expanded="expanded.positioning"
            aria-controls="coaching-pos-body"
            @click="toggleSection('positioning')"
          >
            {{ expanded.positioning ? t('coaching.overview.collapse') : t('coaching.overview.details') }}
            <ChevronUp v-if="expanded.positioning" :size="13" aria-hidden="true" />
            <ChevronDown v-else :size="13" aria-hidden="true" />
          </UiButton>
        </template>

        <p class="coaching-dim-summary">
          <Compass :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.positioning.summary }}
        </p>

        <div
          v-if="expanded.positioning"
          id="coaching-pos-body"
          class="coaching-pos-layout"
          :class="{ 'coaching-pos-layout--with-map': coaching.positioning.deathPoints.length > 0 }"
        >
          <CoachingDeathMap
            v-if="coaching.positioning.deathPoints.length > 0"
            :points="coaching.positioning.deathPoints"
            :map-image="coaching.positioning.mapImage"
            :objectives="coaching.positioning.mapObjectives"
          />

          <dl class="coaching-pos-kpis">
            <UiStat
              :label="t('coaching.overview.positioning.deaths')"
              :value="coaching.positioning.totalDeaths"
              :sub="coaching.positioning.benchDeaths !== null ? t('coaching.overview.normShort', { value: coaching.positioning.benchDeaths }) : undefined"
              boxed
            />
            <UiStat
              v-if="coaching.positioning.avgTimeToKillS !== null"
              :label="t('coaching.overview.positioning.ttk')"
              :hint="t('coaching.overview.positioning.ttkHint')"
              :value="t('coaching.overview.positioning.ttkValue', { seconds: coaching.positioning.avgTimeToKillS })"
              boxed
            />
            <UiStat
              :label="t('coaching.overview.positioning.tavernTime')"
              :value="t('coaching.overview.positioning.tavernTimeValue', { pct: coaching.positioning.deadTimeSharePct })"
              boxed
            />
            <UiStat
              :label="t('coaching.overview.positioning.deathsByPhase')"
              :value="t('coaching.overview.positioning.deathsByPhaseValue', { lane: coaching.positioning.deathsByPhase.lane, mid: coaching.positioning.deathsByPhase.mid, late: coaching.positioning.deathsByPhase.late })"
              boxed
            />
            <UiStat
              v-if="coaching.positioning.deathsOnEnemyHalf !== undefined && coaching.positioning.deathPoints.length > 0"
              :label="t('coaching.overview.positioning.onEnemyHalf')"
              :value="coaching.positioning.deathsOnEnemyHalf"
              :sub="t('coaching.overview.positioning.ofTotal', { total: coaching.positioning.deathPoints.length })"
              boxed
            />
          </dl>
        </div>
      </UiPanel>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.coaching-overview {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.coaching-dim-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.coaching-grid {
  display: grid;
  grid-template-columns: 1fr;
  align-items: stretch;
  gap: var(--space-md);

  @container (min-width: 820px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  &__wide {
    grid-column: 1 / -1;
  }
}

.coaching-dim-summary {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--color-text-secondary);

  svg {
    flex-shrink: 0;
    margin-top: var(--space-3xs);
    color: var(--color-brass-text);
  }
}

.coaching-dim-kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);

  &--economy,
  &--combat {
    grid-template-columns: 1fr;

    @container (min-width: 440px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    @container (min-width: 720px) {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
}

.coaching-dim-delta {
  font-size: var(--text-2xs);
  font-weight: 700;

  &--pos {
    color: var(--color-good-text);
  }

  &--neg {
    color: var(--color-danger-text);
  }
}

.coaching-dim-inline-val {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;

  svg {
    flex-shrink: 0;
  }
}

.coaching-source-diffs {
  @include tabular-nums;

  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}

.coaching-source-diff {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  padding: var(--space-3xs) var(--space-xs);
  font-size: var(--text-2xs);
  color: var(--color-text-secondary);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);
}

.coaching-unlock-strip {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);

  &__label {
    @include eyebrow-label;
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2xs);
  }
}

.coaching-unlock-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  padding: var(--space-2xs) var(--space-xs) var(--space-2xs) var(--space-3xs);
  font-size: var(--text-xs);
  color: var(--color-text-primary);
  background: var(--color-bg-elevated);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);

  &__idx {
    @include tabular-nums;

    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    font-size: var(--text-2xs);
    font-weight: 700;
    color: var(--color-caption-fg);
    background: var(--color-caption-bg);
    border-radius: var(--radius-xs);
  }

  &__well {
    display: inline-flex;
    width: 18px;
    height: 18px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.coaching-ability-bars {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.coaching-ability-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);

  &--picked {
    border-left: 3px solid var(--color-border-brass);
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    font-size: var(--text-xs);
  }

  &__name {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__meta {
    @include tabular-nums;

    color: var(--color-text-muted);

    strong {
      color: var(--color-text-primary);
    }
  }
}

.coaching-imbue-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);

  &__items {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }
}

.coaching-imbue-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
  padding: var(--space-2xs) var(--space-xs);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);

  strong {
    color: var(--color-text-primary);
  }
}

.coaching-pos-layout {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-md);

  &--with-map {
    @container (min-width: 480px) {
      grid-template-columns: 180px minmax(0, 1fr);
      align-items: start;
    }

    @container (min-width: 720px) {
      grid-template-columns: 240px minmax(0, 1fr);
    }
  }
}

.coaching-pos-kpis {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-xs);

  @container (min-width: 680px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.coaching-badge-hint {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);

  &__text {
    margin: 0;
  }
}
</style>
