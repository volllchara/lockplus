import type {
  DeadlockCatalog,
  MatchLaneSummary,
  MatchRootCause,
  MatchScenarioKind,
  MatchTurningPoint,
  PlayerPerformanceRating,
  PlayerRatingPillarKey,
  TeamGoldSourceRow,
  TeamOverviewTotals,
} from '../types/deadlock'
import { RATING_SCORE_BASE } from '../constants/analysis-thresholds'
import { formatSharedNumber, translateAnalyzer } from '../i18n'
import { clamp, computeMean } from '../utils/math'
import { formatDurationShort } from '../utils/time'

interface TeamBaselineContext {
  pillarDelta: Record<PlayerRatingPillarKey, number>
  leavers: PlayerPerformanceRating[]
  ruiners: PlayerPerformanceRating[]
  mvp: PlayerPerformanceRating | null
  topTwoMean: number
}

interface PillarOwnershipShares {
  winner: Record<PlayerRatingPillarKey, number>
  loser: Record<PlayerRatingPillarKey, number>
}

interface TeamRootCauseParams {
  team: 0 | 1
  own: TeamOverviewTotals
  enemy: TeamOverviewTotals
  lanes: MatchLaneSummary[]
  goldSources: TeamGoldSourceRow[]
  turningPoint: MatchTurningPoint | null
  scenario: MatchScenarioKind
  peakLeadLoser: number
  isBrawlMode: boolean
  durationMin: number
  ctx: TeamBaselineContext
  ownership: Record<PlayerRatingPillarKey, number>
  catalog: DeadlockCatalog
}

const PILLAR_KEYS: readonly PlayerRatingPillarKey[] = [
  'laning',
  'economy',
  'combat',
  'utility',
  'objectives',
  'survival',
]

const OWNERSHIP_SUPPRESS_THRESHOLD = 0.35

function createPillarRecord(defaultValue: number): Record<PlayerRatingPillarKey, number> {
  return {
    laning: defaultValue,
    economy: defaultValue,
    combat: defaultValue,
    utility: defaultValue,
    objectives: defaultValue,
    survival: defaultValue,
  }
}

function computeTeamBaselineContext(
  ratings: PlayerPerformanceRating[],
  team: 0 | 1,
  mvpAccountId: number | null,
): TeamBaselineContext {
  const teamRatings = ratings.filter(r => r.team === team)
  const leavers = teamRatings.filter(r => r.verdicts.includes('leaver'))
  const activeRatings = leavers.length > 0 && leavers.length < teamRatings.length
    ? teamRatings.filter(r => !r.verdicts.includes('leaver'))
    : teamRatings

  const pillarDelta = createPillarRecord(0)
  for (const key of PILLAR_KEYS) {
    let sum = 0
    let count = 0
    for (const r of activeRatings) {
      const val = r.pillars[key]
      if (val !== null) {
        sum += val
        count += 1
      }
    }
    pillarDelta[key] = count > 0
      ? (sum / count) - RATING_SCORE_BASE
      : 0
  }

  const ruiners = activeRatings
    .filter(r => r.isRuiner)
    .sort((a, b) => a.score - b.score)
  const mvp = mvpAccountId !== null
    ? teamRatings.find(r => r.accountId === mvpAccountId) ?? null
    : null
  const topTwo = activeRatings
    .map(r => r.score)
    .sort((a, b) => b - a)
    .slice(0, 2)

  return {
    pillarDelta,
    leavers,
    ruiners,
    mvp,
    topTwoMean: computeMean(topTwo),
  }
}

/**
 * Decomposes each pillar's inter-team gap into Winner outperformance vs baseline
 * (X_W - μ_0) and Loser underperformance vs baseline (μ_0 - X_L) using Laplace-smoothed shares.
 */
function computePillarOwnershipShares(
  winnerCtx: TeamBaselineContext,
  loserCtx: TeamBaselineContext,
): PillarOwnershipShares {
  const winner = createPillarRecord(0.5)
  const loser = createPillarRecord(0.5)
  for (const key of PILLAR_KEYS) {
    const wDelta = Math.max(0, winnerCtx.pillarDelta[key])
    const lDelta = Math.max(0, -loserCtx.pillarDelta[key])
    const denom = wDelta + lDelta + 2
    winner[key] = (wDelta + 1) / denom
    loser[key] = (lDelta + 1) / denom
  }
  return { winner, loser }
}

function applyOwnershipWeight(rawCappedScore: number, share: number, roleBias = 0): number {
  return Math.round(rawCappedScore * (0.35 + 0.95 * share) + roleBias)
}

function resolveHeroLabel(catalog: DeadlockCatalog, heroId: number): string {
  return catalog.heroes[heroId]?.name ?? translateAnalyzer('rootCauses.playerFallback')
}

function selectTopSoulSourceDelta(
  goldSources: TeamGoldSourceRow[],
  sign: 1 | -1,
  direction: 1 | -1,
): (TeamGoldSourceRow & { teamDelta: number, magnitude: number }) | null {
  const candidates = goldSources
    .filter(r => r.unit === 'souls' && r.key !== 'deathLoss')
    .map((r) => {
      const teamDelta = r.diff * sign
      return {
        ...r,
        teamDelta,
        magnitude: teamDelta * direction,
      }
    })
    .filter(r => r.magnitude >= 2500)
    .sort((a, b) => b.magnitude - a.magnitude)

  return candidates.find(r => r.key !== 'kills') ?? candidates[0] ?? null
}

function computeObjectivesRawMetrics(
  ahead: TeamOverviewTotals,
  behind: TeamOverviewTotals,
): { flexGapMin: number, walkerGap: number, bossGap: number, rawImpact: number } {
  const flexGapMin = behind.flexSlotDeficitMin
  const walkerGap = ahead.walkersDestroyed - behind.walkersDestroyed
  const bossGap = ahead.bossDamage - behind.bossDamage
  const rawImpact = Math.min(
    64,
    flexGapMin * 3.5 + Math.max(0, walkerGap) * 15 + (bossGap >= 15000
      ? 10
      : 0),
  )
  return {
    flexGapMin,
    walkerGap,
    bossGap,
    rawImpact,
  }
}

function computeUncheckedSustainGap(
  healer: TeamOverviewTotals,
  opponent: TeamOverviewTotals,
  durScale: number,
): { healGap: number, antiHealRatio: number, impactScore: number } | null {
  const healGap = healer.playerHealing - opponent.playerHealing
  const grossHeal = healer.playerHealing + opponent.healPrevented
  const antiHealRatio = grossHeal > 0
    ? opponent.healPrevented / grossHeal
    : 1
  if (
    healer.playerHealing < Math.round(25000 * durScale)
    || healGap < Math.round(10000 * durScale)
    || antiHealRatio >= 0.25
  ) {
    return null
  }
  return {
    healGap,
    antiHealRatio,
    impactScore: Math.min(66, Math.round(healGap / (550 * durScale))),
  }
}

function buildFallbackCause(
  isWinner: boolean,
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
): MatchRootCause {
  const dmgDiff = isWinner
    ? own.playerDamage - enemy.playerDamage
    : enemy.playerDamage - own.playerDamage
  return {
    id: 'overall-balance',
    category: 'combat',
    severity: 'low',
    title: isWinner
      ? translateAnalyzer('rootCauses.fallbackWinTitle')
      : translateAnalyzer('rootCauses.fallbackLossTitle'),
    metricLabel: `${own.kills}/${own.deaths} K/D`,
    detail: dmgDiff > 0
      ? (isWinner
          ? translateAnalyzer('rootCauses.fallbackWinDmgDetail', {
              diff: formatSharedNumber(dmgDiff),
            })
          : translateAnalyzer('rootCauses.fallbackLossDmgDetail', {
              diff: formatSharedNumber(dmgDiff),
            }))
      : (isWinner
          ? translateAnalyzer('rootCauses.fallbackWinCloseDetail')
          : translateAnalyzer('rootCauses.fallbackLossCloseDetail')),
    impactScore: 10,
  }
}

function finalizeRootCauses(
  candidates: Array<MatchRootCause | null>,
  isWinner: boolean,
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  fallbackExtra?: MatchRootCause | null,
): MatchRootCause[] {
  const causes = candidates.filter((c): c is MatchRootCause => c !== null)
  if (causes.length < 2 && fallbackExtra)
    causes.push(fallbackExtra)
  if (causes.length === 0)
    causes.push(buildFallbackCause(isWinner, own, enemy))
  return causes
    .sort((a, b) => b.impactScore - a.impactScore)
    .slice(0, 4)
}

// ---------------------------------------------------------------------------
// Asymmetric Winner Drivers ("За счёт чего победила команда")
// Anchored on positive baseline outperformance (X_A - μ_0), win conditions,
// carry efficiency, macro conversion, and counter-play execution.
// ---------------------------------------------------------------------------

function buildWinnerTurningPointCause(
  turningPoint: MatchTurningPoint | null,
  scenario: MatchScenarioKind,
  peakLeadLoser: number,
): MatchRootCause | null {
  if (!turningPoint)
    return null

  const eventsPart = turningPoint.events.length > 0
    ? translateAnalyzer('rootCauses.eventsPart', {
        events: turningPoint.events.join(', '),
      })
    : ''

  if (scenario === 'comeback' && peakLeadLoser >= 5000) {
    return {
      id: 'comeback-turning-point',
      category: 'turning_point',
      severity: 'high',
      title: translateAnalyzer('rootCauses.winComebackTitle', {
        start: turningPoint.startMinute,
        end: turningPoint.endMinute,
      }),
      metricLabel: translateAnalyzer('rootCauses.winSwingMetric', {
        souls: formatSharedNumber(turningPoint.swingSouls),
      }),
      detail: translateAnalyzer('rootCauses.winComebackDetail', {
        peak: formatSharedNumber(peakLeadLoser),
        swing: formatSharedNumber(turningPoint.swingSouls),
        events: eventsPart,
      }),
      impactScore: Math.min(82, Math.round(turningPoint.swingSouls / 95) + 14),
    }
  }

  if (turningPoint.swingSouls < 3000)
    return null

  return {
    id: 'turning-point-win',
    category: 'turning_point',
    severity: turningPoint.swingSouls >= 6000
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winTurningTitle', {
      start: turningPoint.startMinute,
      end: turningPoint.endMinute,
    }),
    metricLabel: translateAnalyzer('rootCauses.winSwingMetric', {
      souls: formatSharedNumber(turningPoint.swingSouls),
    }),
    detail: `${turningPoint.summary}${eventsPart}`,
    impactScore: Math.min(64, Math.round(turningPoint.swingSouls / 125)),
  }
}

function buildWinnerObjectivesCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  objBaseline: number,
  ownershipShare: number,
): MatchRootCause | null {
  const { flexGapMin, walkerGap, bossGap, rawImpact } = computeObjectivesRawMetrics(own, enemy)
  if (flexGapMin < 4 && walkerGap < 1 && bossGap < 15000)
    return null
  if (ownershipShare < OWNERSHIP_SUPPRESS_THRESHOLD && walkerGap < 2 && flexGapMin < 8)
    return null
  if (objBaseline < 2 && walkerGap < 2 && flexGapMin < 6)
    return null

  const impact = Math.min(76, applyOwnershipWeight(rawImpact, ownershipShare))
  let metricLabel = translateAnalyzer('rootCauses.winObjMetricBoss', {
    gap: formatSharedNumber(bossGap),
  })
  if (flexGapMin >= 1)
    metricLabel = translateAnalyzer('rootCauses.winObjMetricSlots', { mins: flexGapMin })
  else if (walkerGap >= 1)
    metricLabel = translateAnalyzer('rootCauses.objMetricWalkers', { own: own.walkersDestroyed, enemy: enemy.walkersDestroyed })

  const slotPart = flexGapMin >= 1
    ? translateAnalyzer('rootCauses.winObjSlotPart', { mins: flexGapMin })
    : ''
  return {
    id: 'objectives-flex-win',
    category: 'objectives',
    severity: flexGapMin >= 8 || walkerGap >= 2
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winObjTitle'),
    metricLabel,
    detail: translateAnalyzer('rootCauses.objDetail', {
      ownSlots: own.unlockedFlexSlots,
      enemySlots: enemy.unlockedFlexSlots,
      slotPart,
      ownDmg: formatSharedNumber(own.bossDamage),
      enemyDmg: formatSharedNumber(enemy.bossDamage),
    }),
    impactScore: Math.round(impact),
  }
}

function buildWinnerMidBossCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
): MatchRootCause | null {
  const mbClaimGap = own.midBossClaims - enemy.midBossClaims
  if (mbClaimGap <= 0 && own.midBossSteals <= 0)
    return null

  const impact = Math.min(80, Math.max(0, mbClaimGap) * 34 + (mbClaimGap >= 1
    ? 8
    : 0) + own.midBossSteals * 36)
  const stealPart = own.midBossSteals > 0
    ? translateAnalyzer('rootCauses.midBossStealPart', { count: own.midBossSteals })
    : ''
  return {
    id: 'mid-boss-win',
    category: 'mid_boss',
    severity: own.midBossSteals > 0 || mbClaimGap >= 2
      ? 'high'
      : 'medium',
    title: own.midBossSteals > 0
      ? translateAnalyzer('rootCauses.winMidBossTitleSteal')
      : translateAnalyzer('rootCauses.winMidBossTitleControl'),
    metricLabel: `${own.midBossClaims}:${enemy.midBossClaims} Rejuvenator`,
    detail: translateAnalyzer('rootCauses.midBossDetail', {
      own: own.midBossClaims,
      enemy: enemy.midBossClaims,
      stealPart,
      deathPart: '',
    }),
    impactScore: Math.round(impact),
  }
}

function buildWinnerLaningCause(
  team: 0 | 1,
  lanes: MatchLaneSummary[],
  sign: 1 | -1,
  scenario: MatchScenarioKind,
  laningBaseline: number,
): MatchRootCause | null {
  if (lanes.length === 0)
    return null
  const wonLanes = lanes.filter(l => l.winner === team)
  const totalLaneDiff = lanes.reduce((sum, l) => sum + l.netWorthDiffAt9m * sign, 0)
  if (wonLanes.length < 2 && totalLaneDiff < 2500)
    return null

  const topLane = [...lanes].sort((a, b) => ((b.netWorthDiffAt9m - a.netWorthDiffAt9m) * sign))[0]!
  const topDiff = Math.round(topLane.netWorthDiffAt9m * sign)
  const signedTopDiff = `${topDiff >= 0
    ? '+'
    : ''}${formatSharedNumber(topDiff)}`
  const snowballBonus = scenario === 'snowball'
    ? 10
    : 0
  return {
    id: 'laning-advantage',
    category: 'laning',
    severity: wonLanes.length >= 2 && totalLaneDiff >= 3500
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winLaningTitle'),
    metricLabel: translateAnalyzer('rootCauses.winLaningMetric', {
      souls: formatSharedNumber(Math.round(Math.max(0, totalLaneDiff))),
    }),
    detail: translateAnalyzer('rootCauses.winLaningDetail', {
      won: wonLanes.length,
      total: lanes.length,
      lane: topLane.laneName,
      diff: signedTopDiff,
    }),
    impactScore: Math.min(70, Math.round(Math.max(0, totalLaneDiff) / 110 + wonLanes.length * 14 + snowballBonus + Math.max(0, laningBaseline) * 1.2)),
  }
}

function buildWinnerEconomyCause(
  goldSources: TeamGoldSourceRow[],
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  sign: 1 | -1,
  economyBaseline: number,
  ownershipShare: number,
): MatchRootCause | null {
  // Exclude deathLoss: enemy losing souls on deaths is their self-inflicted leak, not winner's farm engine
  const topSource = selectTopSoulSourceDelta(goldSources, sign, 1)
  const totalNwDelta = own.netWorth - enemy.netWorth
  if (!topSource || totalNwDelta < 3000)
    return null
  if (ownershipShare < OWNERSHIP_SUPPRESS_THRESHOLD)
    return null
  if (economyBaseline < 3 && topSource.teamDelta < 6000)
    return null

  const rawImpact = Math.min(58, topSource.teamDelta / 160)
  return {
    id: `economy-lead-${topSource.key}`,
    category: 'economy',
    severity: topSource.teamDelta >= 7000
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winEconomyTitle', {
      label: topSource.label.toLowerCase(),
    }),
    metricLabel: translateAnalyzer('rootCauses.winSwingMetric', {
      souls: formatSharedNumber(topSource.teamDelta),
    }),
    detail: translateAnalyzer('rootCauses.winEconomyDetail', {
      label: topSource.label,
      delta: formatSharedNumber(topSource.teamDelta),
      total: formatSharedNumber(totalNwDelta),
    }),
    impactScore: Math.min(68, applyOwnershipWeight(rawImpact, ownershipShare, 6)),
  }
}

function buildWinnerMvpCarryCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  mvp: PlayerPerformanceRating,
  dpsRatio: number,
  impact: number,
  catalog: DeadlockCatalog,
): MatchRootCause {
  const heroName = resolveHeroLabel(catalog, mvp.heroId)
  const pctMore = Math.round(Math.max(0, dpsRatio - 1) * 100)
  const effPart = pctMore >= 8
    ? translateAnalyzer('rootCauses.winMvpEffPart', { pct: pctMore })
    : ''
  return {
    id: 'combat-carry-engine',
    category: 'combat',
    severity: mvp.score >= 82 || dpsRatio >= 1.2
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winMvpTitle'),
    metricLabel: `MVP ${heroName} (${mvp.grade})`,
    detail: translateAnalyzer('rootCauses.winMvpDetail', {
      hero: heroName,
      score: mvp.score,
      ownDmg: formatSharedNumber(own.playerDamage),
      enemyDmg: formatSharedNumber(enemy.playerDamage),
      effPart,
    }),
    impactScore: Math.round(impact),
  }
}

function buildWinnerCombatEngineCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  ctx: TeamBaselineContext,
  catalog: DeadlockCatalog,
  durScale: number,
): MatchRootCause | null {
  const ownDps = own.netWorth > 0
    ? own.playerDamage / own.netWorth
    : 0
  const enemyDps = enemy.netWorth > 0
    ? enemy.playerDamage / enemy.netWorth
    : 0
  const dpsRatio = enemyDps > 0
    ? ownDps / enemyDps
    : 1
  const dmgDiff = own.playerDamage - enemy.playerDamage
  const combatBaseline = ctx.pillarDelta.combat
  const strongMvp = ctx.mvp !== null && ctx.mvp.score >= 74 && ctx.topTwoMean >= 66
  const highBaseline = combatBaseline >= 5 && dmgDiff > 0
  const highEfficiency = dpsRatio >= 1.15 && dmgDiff >= Math.round(5000 * durScale)

  if (!highBaseline && !highEfficiency && !strongMvp)
    return null

  const impact = Math.min(
    72,
    Math.max(0, combatBaseline) * 2.4 + Math.max(0, dpsRatio - 1) * 85 + (strongMvp
      ? 16
      : 0),
  )
  if (strongMvp && ctx.mvp)
    return buildWinnerMvpCarryCause(own, enemy, ctx.mvp, dpsRatio, impact, catalog)

  const pctMore = Math.round(Math.max(0, dpsRatio - 1) * 100)
  return {
    id: 'combat-efficiency-win',
    category: 'combat',
    severity: dpsRatio >= 1.22 || combatBaseline >= 10
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winCombatTitle'),
    metricLabel: pctMore >= 8
      ? translateAnalyzer('rootCauses.winCombatMetricEff', { pct: pctMore })
      : translateAnalyzer('rootCauses.winCombatMetricDmg', {
          diff: formatSharedNumber(dmgDiff),
        }),
    detail: translateAnalyzer('rootCauses.winCombatDetail', {
      ownDmg: formatSharedNumber(own.playerDamage),
      enemyDmg: formatSharedNumber(enemy.playerDamage),
      ownDps: ownDps.toFixed(2),
      enemyDps: enemyDps.toFixed(2),
    }),
    impactScore: Math.round(impact),
  }
}

function buildWinnerHardCcCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  utilityBaseline: number,
  ownershipShare: number,
  durScale: number,
): MatchRootCause | null {
  const ccGap = own.hardCcSeconds - enemy.hardCcSeconds
  if (ccGap < Math.round(20 * durScale) || own.hardCcSeconds < Math.round(35 * durScale))
    return null
  if (ownershipShare < OWNERSHIP_SUPPRESS_THRESHOLD)
    return null
  if (utilityBaseline < 2 && ccGap < Math.round(35 * durScale))
    return null

  const rawImpact = Math.min(54, (ccGap / durScale) * 0.85)
  return {
    id: 'hard-cc-lead',
    category: 'combat',
    severity: ccGap >= Math.round(45 * durScale)
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winCcTitle'),
    metricLabel: translateAnalyzer('rootCauses.ccMetric', { own: own.hardCcSeconds, enemy: enemy.hardCcSeconds }),
    detail: translateAnalyzer('rootCauses.winCcDetail', {
      gap: ccGap.toFixed(0),
    }),
    impactScore: Math.min(66, applyOwnershipWeight(rawImpact, ownershipShare, 5)),
  }
}

function buildWinnerSustainOrAntiHealCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  durScale: number,
): MatchRootCause | null {
  // Branch 1 (winner-specific counter-play): neutralized heavy enemy sustain with anti-heal
  const grossEnemyHeal = enemy.playerHealing + own.healPrevented
  const ownAntiHealRatio = grossEnemyHeal > 0
    ? own.healPrevented / grossEnemyHeal
    : 0
  if (
    enemy.playerHealing >= Math.round(22000 * durScale)
    && ownAntiHealRatio >= 0.28
    && own.healPrevented >= Math.round(9000 * durScale)
  ) {
    return {
      id: 'anti-heal-counterplay-win',
      category: 'combat',
      severity: ownAntiHealRatio >= 0.36
        ? 'high'
        : 'medium',
      title: translateAnalyzer('rootCauses.winAntiHealTitle'),
      metricLabel: translateAnalyzer('rootCauses.winAntiHealMetric', {
        pct: Math.round(ownAntiHealRatio * 100),
      }),
      detail: translateAnalyzer('rootCauses.winAntiHealDetail', {
        prevented: formatSharedNumber(own.healPrevented),
        pct: Math.round(ownAntiHealRatio * 100),
      }),
      impactScore: Math.min(68, Math.round(own.healPrevented / (450 * durScale) + ownAntiHealRatio * 35)),
    }
  }

  // Branch 2: won through superior team sustain
  const sustain = computeUncheckedSustainGap(own, enemy, durScale)
  if (!sustain)
    return null

  return {
    id: 'sustain-advantage',
    category: 'combat',
    severity: sustain.healGap >= Math.round(25000 * durScale)
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winSustainTitle'),
    metricLabel: translateAnalyzer('rootCauses.winSustainMetric', {
      gap: formatSharedNumber(sustain.healGap),
    }),
    detail: translateAnalyzer('rootCauses.winSustainDetail', {
      ownHeal: formatSharedNumber(own.playerHealing),
      gap: formatSharedNumber(sustain.healGap),
      enemyPrevented: formatSharedNumber(enemy.healPrevented),
      pct: Math.round(sustain.antiHealRatio * 100),
    }),
    impactScore: sustain.impactScore,
  }
}

function buildWinnerSurvivalCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  survivalBaseline: number,
  ownershipShare: number,
  durScale: number,
): MatchRootCause | null {
  const deadGapS = enemy.totalDeadTimeS - own.totalDeadTimeS
  const lateDeathGap = enemy.lateDeaths - own.lateDeaths
  if (deadGapS < Math.round(120 * durScale) && lateDeathGap < 4)
    return null
  // Tavern time is naturally a loser failure-mode; only credit winner when winner truly excelled vs baseline
  if (ownershipShare < 0.55 || survivalBaseline < 6)
    return null

  const metricLabel = deadGapS > 0
    ? translateAnalyzer('rootCauses.winSurvivalMetricTavern', {
        time: formatDurationShort(deadGapS),
      })
    : translateAnalyzer('rootCauses.winSurvivalMetricLate', { count: lateDeathGap })
  const rawImpact = Math.min(48, Math.max(0, deadGapS) / (7 * durScale) + Math.max(0, lateDeathGap) * 4)
  return {
    id: 'tavern-time-win',
    category: 'combat',
    severity: deadGapS >= Math.round(240 * durScale) || lateDeathGap >= 6
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.winSurvivalTitle'),
    metricLabel,
    detail: translateAnalyzer('rootCauses.survivalDetail', {
      ownTime: formatDurationShort(own.totalDeadTimeS),
      enemyTime: formatDurationShort(enemy.totalDeadTimeS),
      ownLate: own.lateDeaths,
      enemyLate: enemy.lateDeaths,
    }),
    impactScore: Math.min(54, applyOwnershipWeight(rawImpact, ownershipShare, -10)),
  }
}

function buildWinnerDrivers(params: TeamRootCauseParams): MatchRootCause[] {
  const { team, own, enemy, lanes, goldSources, turningPoint, scenario, peakLeadLoser, isBrawlMode, durationMin, ctx, ownership, catalog } = params
  const sign: 1 | -1 = team === 0
    ? 1
    : -1
  const durScale = clamp(durationMin / 30, 0.55, 1.35)
  const candidates: Array<MatchRootCause | null> = [
    buildWinnerTurningPointCause(turningPoint, scenario, peakLeadLoser),
    buildWinnerEconomyCause(goldSources, own, enemy, sign, ctx.pillarDelta.economy, ownership.economy),
    buildWinnerCombatEngineCause(own, enemy, ctx, catalog, durScale),
    buildWinnerHardCcCause(own, enemy, ctx.pillarDelta.utility, ownership.utility, durScale),
    buildWinnerSustainOrAntiHealCause(own, enemy, durScale),
    buildWinnerSurvivalCause(own, enemy, ctx.pillarDelta.survival, ownership.survival, durScale),
  ]
  if (!isBrawlMode) {
    candidates.push(
      buildWinnerObjectivesCause(own, enemy, ctx.pillarDelta.objectives, ownership.objectives),
      buildWinnerMidBossCause(own, enemy),
      buildWinnerLaningCause(team, lanes, sign, scenario, ctx.pillarDelta.laning),
    )
  }

  return finalizeRootCauses(candidates, true, own, enemy)
}

// ---------------------------------------------------------------------------
// Asymmetric Loser Deficits ("Чего не хватило команде для победы")
// Anchored on negative baseline deficits (μ_0 - X_B), unconverted leads,
// roster breakdowns (leaver / low-impact outlier), unforced leaks, and missing counter-play.
// ---------------------------------------------------------------------------

function buildLoserUnconvertedLeadCause(
  own: TeamOverviewTotals,
  turningPoint: MatchTurningPoint | null,
  scenario: MatchScenarioKind,
  peakLeadLoser: number,
  isBrawlMode: boolean,
): MatchRootCause | null {
  if (scenario !== 'comeback' || peakLeadLoser < 5000)
    return null

  const objPart = !isBrawlMode
    ? translateAnalyzer('rootCauses.lossUnconvertedObjPart', {
        walkers: own.walkersDestroyed,
        rejuv: own.midBossClaims,
      })
    : ''
  const tpPart = turningPoint
    ? translateAnalyzer('rootCauses.lossUnconvertedTpPart', {
        start: turningPoint.startMinute,
        end: turningPoint.endMinute,
      })
    : ''
  return {
    id: 'unconverted-lead',
    category: 'turning_point',
    severity: 'high',
    title: translateAnalyzer('rootCauses.lossUnconvertedTitle'),
    metricLabel: translateAnalyzer('rootCauses.lossUnconvertedMetric', {
      souls: formatSharedNumber(peakLeadLoser),
    }),
    detail: translateAnalyzer('rootCauses.lossUnconvertedDetail', {
      peak: formatSharedNumber(peakLeadLoser),
      objPart,
      tpPart,
    }),
    impactScore: Math.min(82, Math.round(peakLeadLoser / 180) + 28),
  }
}

function buildLoserRosterBreakdownCause(
  ctx: TeamBaselineContext,
  catalog: DeadlockCatalog,
): MatchRootCause | null {
  if (ctx.leavers.length > 0) {
    const earliest = [...ctx.leavers].sort((a, b) => (a.abandonMatchTimeS ?? 0) - (b.abandonMatchTimeS ?? 0))[0]!
    const abandonS = earliest.abandonMatchTimeS ?? 0
    const heroName = resolveHeroLabel(catalog, earliest.heroId)
    return {
      id: 'roster-leaver',
      category: 'combat',
      severity: 'high',
      title: translateAnalyzer('rootCauses.lossLeaverTitle'),
      metricLabel: translateAnalyzer('rootCauses.lossLeaverMetric', {
        time: formatDurationShort(abandonS),
      }),
      detail: translateAnalyzer('rootCauses.lossLeaverDetail', {
        hero: heroName,
        time: formatDurationShort(abandonS),
      }),
      impactScore: 78,
    }
  }

  if (ctx.ruiners.length === 0)
    return null

  const worst = ctx.ruiners[0]!
  const heroName = resolveHeroLabel(catalog, worst.heroId)
  const reasonPart = worst.ruinReasons[0]
    ? ` (${worst.ruinReasons[0]})`
    : ''
  return {
    id: 'roster-low-impact',
    category: 'combat',
    severity: worst.score <= 34 || ctx.ruiners.length >= 2
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossLowImpactTitle'),
    metricLabel: translateAnalyzer('rootCauses.lossLowImpactMetric', {
      hero: heroName,
      grade: worst.grade,
      delta: worst.teamMedianDelta,
    }),
    detail: translateAnalyzer('rootCauses.lossLowImpactDetail', {
      hero: heroName,
      absDelta: Math.abs(worst.teamMedianDelta),
      reasonPart,
    }),
    impactScore: Math.min(64, Math.round((RATING_SCORE_BASE - worst.score) * 1.4 + Math.abs(worst.teamMedianDelta) * 0.9)),
  }
}

function buildLoserTurningPointFallback(
  turningPoint: MatchTurningPoint | null,
  scenario: MatchScenarioKind,
): MatchRootCause | null {
  if (scenario === 'comeback' || !turningPoint || turningPoint.swingSouls < 3000)
    return null

  const eventsDetail = turningPoint.events.length > 0
    ? translateAnalyzer('rootCauses.lossTurningDetailEvents', {
        start: turningPoint.startMinute,
        end: turningPoint.endMinute,
        souls: formatSharedNumber(turningPoint.swingSouls),
        events: turningPoint.events.join(', '),
      })
    : translateAnalyzer('rootCauses.lossTurningDetailPlain', {
        start: turningPoint.startMinute,
        end: turningPoint.endMinute,
        souls: formatSharedNumber(turningPoint.swingSouls),
      })
  return {
    id: 'turning-point',
    category: 'turning_point',
    severity: turningPoint.swingSouls >= 6000
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossTurningTitle', {
      start: turningPoint.startMinute,
      end: turningPoint.endMinute,
    }),
    metricLabel: translateAnalyzer('rootCauses.lossTurningMetric', {
      souls: formatSharedNumber(turningPoint.swingSouls),
    }),
    detail: eventsDetail,
    impactScore: Math.min(48, Math.round(turningPoint.swingSouls / 180)),
  }
}

function buildLoserObjectivesCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  objDeficit: number,
  ownershipShare: number,
): MatchRootCause | null {
  const { flexGapMin, walkerGap, bossGap, rawImpact } = computeObjectivesRawMetrics(enemy, own)
  if (flexGapMin < 4 && walkerGap < 1 && bossGap < 15000)
    return null
  if (ownershipShare < OWNERSHIP_SUPPRESS_THRESHOLD && flexGapMin < 8 && walkerGap < 2)
    return null
  if (objDeficit < 2 && flexGapMin < 6 && walkerGap < 2)
    return null

  const impact = Math.min(76, applyOwnershipWeight(rawImpact, ownershipShare, 4))
  let metricLabel = translateAnalyzer('rootCauses.lossObjMetricBoss', {
    gap: formatSharedNumber(bossGap),
  })
  if (flexGapMin >= 1)
    metricLabel = translateAnalyzer('rootCauses.lossObjMetricSlots', { mins: flexGapMin })
  else if (walkerGap >= 1)
    metricLabel = translateAnalyzer('rootCauses.objMetricWalkers', { own: own.walkersDestroyed, enemy: enemy.walkersDestroyed })

  const slotPart = flexGapMin >= 1
    ? translateAnalyzer('rootCauses.lossObjSlotPart', { mins: flexGapMin })
    : ''
  return {
    id: 'objectives-flex',
    category: 'objectives',
    severity: flexGapMin >= 8 || walkerGap >= 2
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossObjTitle'),
    metricLabel,
    detail: translateAnalyzer('rootCauses.objDetail', {
      ownSlots: own.unlockedFlexSlots,
      enemySlots: enemy.unlockedFlexSlots,
      slotPart,
      ownDmg: formatSharedNumber(own.bossDamage),
      enemyDmg: formatSharedNumber(enemy.bossDamage),
    }),
    impactScore: Math.round(impact),
  }
}

function buildLoserMidBossCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
): MatchRootCause | null {
  const mbClaimGap = enemy.midBossClaims - own.midBossClaims
  if (mbClaimGap <= 0 && enemy.midBossSteals <= 0 && own.deathsBeforeEnemyMidBoss < 2)
    return null

  const impact = Math.min(80, Math.max(0, mbClaimGap) * 34 + enemy.midBossSteals * 36 + own.deathsBeforeEnemyMidBoss * 10)
  const stealPart = enemy.midBossSteals > 0
    ? translateAnalyzer('rootCauses.midBossStealPart', { count: enemy.midBossSteals })
    : ''
  const deathPart = own.deathsBeforeEnemyMidBoss > 0
    ? translateAnalyzer(
        'rootCauses.lossMidBossDeathPart',
        {
          count: formatSharedNumber(own.deathsBeforeEnemyMidBoss),
        },
        own.deathsBeforeEnemyMidBoss,
      )
    : ''
  return {
    id: 'mid-boss',
    category: 'mid_boss',
    severity: enemy.midBossSteals > 0 || mbClaimGap >= 2
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossMidBossTitle'),
    metricLabel: `${own.midBossClaims}:${enemy.midBossClaims} Rejuvenator`,
    detail: translateAnalyzer('rootCauses.midBossDetail', {
      own: own.midBossClaims,
      enemy: enemy.midBossClaims,
      stealPart,
      deathPart,
    }),
    impactScore: Math.round(impact),
  }
}

function buildLoserLaningCause(
  team: 0 | 1,
  lanes: MatchLaneSummary[],
  sign: 1 | -1,
  laningDeficit: number,
): MatchRootCause | null {
  if (lanes.length === 0)
    return null
  const lostLanes = lanes.filter(l => l.winner !== null && l.winner !== team)
  const totalLaneDiff = lanes.reduce((sum, l) => sum + l.netWorthDiffAt9m * sign, 0)
  const deficit = -totalLaneDiff
  if (lostLanes.length < 2 && deficit < 2500)
    return null

  const worstLane = [...lanes].sort((a, b) => ((a.netWorthDiffAt9m - b.netWorthDiffAt9m) * sign))[0]!
  const worstDiff = Math.round(worstLane.netWorthDiffAt9m * sign)
  return {
    id: 'laning-deficit',
    category: 'laning',
    severity: lostLanes.length >= 2 && deficit >= 3500
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossLaningTitle'),
    metricLabel: translateAnalyzer('rootCauses.lossLaningMetric', {
      diff: `${totalLaneDiff >= 0
        ? '+'
        : ''}${formatSharedNumber(Math.round(totalLaneDiff))}`,
    }),
    detail: translateAnalyzer('rootCauses.lossLaningDetail', {
      lost: lostLanes.length,
      total: lanes.length,
      lane: worstLane.laneName,
      diff: formatSharedNumber(worstDiff),
    }),
    impactScore: Math.min(70, Math.round(Math.max(0, deficit) / 110 + lostLanes.length * 14 + Math.max(0, laningDeficit) * 1.2)),
  }
}

function buildLoserDeathGoldLeakCause(
  team: 0 | 1,
  goldSources: TeamGoldSourceRow[],
  economyDeficit: number,
  durScale: number,
): MatchRootCause | null {
  const deathLossRow = goldSources.find(r => r.key === 'deathLoss')
  if (!deathLossRow)
    return null
  const ownDeathLoss = team === 0
    ? deathLossRow.team0Value
    : deathLossRow.team1Value
  const enemyDeathLoss = team === 0
    ? deathLossRow.team1Value
    : deathLossRow.team0Value
  const deathLossGap = ownDeathLoss - enemyDeathLoss
  if (ownDeathLoss < Math.round(6000 * durScale) || deathLossGap < Math.round(2500 * durScale))
    return null

  return {
    id: 'economy-leak-deathLoss',
    category: 'economy',
    severity: deathLossGap >= Math.round(5000 * durScale)
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossDeathGoldTitle'),
    metricLabel: translateAnalyzer('rootCauses.lossDeathGoldMetric', {
      souls: formatSharedNumber(ownDeathLoss),
    }),
    detail: translateAnalyzer('rootCauses.lossDeathGoldDetail', {
      own: formatSharedNumber(ownDeathLoss),
      gap: formatSharedNumber(deathLossGap),
    }),
    impactScore: Math.min(70, Math.round(deathLossGap / (110 * durScale) + Math.max(0, economyDeficit) * 1.2)),
  }
}

function buildLoserEconomyLeakCause(
  team: 0 | 1,
  goldSources: TeamGoldSourceRow[],
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  sign: 1 | -1,
  economyDeficit: number,
  ownershipShare: number,
  durScale: number,
): MatchRootCause | null {
  // Check self-inflicted death gold loss first (purely loser-specific leak)
  const deathLeak = buildLoserDeathGoldLeakCause(team, goldSources, economyDeficit, durScale)
  if (deathLeak)
    return deathLeak

  const topSource = selectTopSoulSourceDelta(goldSources, sign, -1)
  const totalNwDeficit = enemy.netWorth - own.netWorth
  if (!topSource || totalNwDeficit < 3000)
    return null
  // Suppress macro-farm mirror if winner's out-farming drove the gap rather than loser falling below baseline
  if (ownershipShare < 0.45 && economyDeficit < 6)
    return null
  if (economyDeficit < 2 && topSource.magnitude < 5500)
    return null

  const rawImpact = Math.min(54, topSource.magnitude / 160)
  return {
    id: `economy-leak-${topSource.key}`,
    category: 'economy',
    severity: topSource.magnitude >= 7000
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossEconomyTitle', {
      label: topSource.label.toLowerCase(),
    }),
    metricLabel: translateAnalyzer('rootCauses.lossEconomyMetric', {
      delta: formatSharedNumber(topSource.teamDelta),
    }),
    detail: translateAnalyzer('rootCauses.lossEconomyDetail', {
      label: topSource.label,
      mag: formatSharedNumber(topSource.magnitude),
      total: formatSharedNumber(totalNwDeficit),
    }),
    impactScore: Math.min(62, applyOwnershipWeight(rawImpact, ownershipShare, -4)),
  }
}

function buildLoserTavernCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  survivalDeficit: number,
  ownershipShare: number,
  durScale: number,
): MatchRootCause | null {
  const deadGapS = own.totalDeadTimeS - enemy.totalDeadTimeS
  const lateDeathGap = own.lateDeaths - enemy.lateDeaths
  if (deadGapS < Math.round(120 * durScale) && lateDeathGap < 4)
    return null
  if (ownershipShare < OWNERSHIP_SUPPRESS_THRESHOLD)
    return null
  if (survivalDeficit < 3 && deadGapS < Math.round(210 * durScale))
    return null

  const metricLabel = deadGapS > 0
    ? translateAnalyzer('rootCauses.lossTavernMetricTime', {
        time: formatDurationShort(deadGapS),
      })
    : translateAnalyzer('rootCauses.lossTavernMetricLate', { count: lateDeathGap })
  const rawImpact = Math.min(58, Math.max(0, deadGapS) / (5.5 * durScale) + Math.max(0, lateDeathGap) * 5.5)
  return {
    id: 'tavern-time',
    category: 'combat',
    severity: deadGapS >= Math.round(240 * durScale) || lateDeathGap >= 6
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossTavernTitle'),
    metricLabel,
    detail: translateAnalyzer('rootCauses.survivalDetail', {
      ownTime: formatDurationShort(own.totalDeadTimeS),
      enemyTime: formatDurationShort(enemy.totalDeadTimeS),
      ownLate: own.lateDeaths,
      enemyLate: enemy.lateDeaths,
    }),
    impactScore: Math.min(72, applyOwnershipWeight(rawImpact, ownershipShare, 6)),
  }
}

function buildLoserHardCcCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  utilityDeficit: number,
  ownershipShare: number,
  durScale: number,
): MatchRootCause | null {
  const ccGap = enemy.hardCcSeconds - own.hardCcSeconds
  if (ccGap < Math.round(20 * durScale) || enemy.hardCcSeconds < Math.round(35 * durScale))
    return null
  if (ownershipShare < 0.45 && utilityDeficit < 6)
    return null
  if (utilityDeficit < 3 && ccGap < Math.round(40 * durScale))
    return null

  const rawImpact = Math.min(52, (ccGap / durScale) * 0.8)
  return {
    id: 'hard-cc-gap',
    category: 'combat',
    severity: ccGap >= Math.round(45 * durScale)
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossCcTitle'),
    metricLabel: translateAnalyzer('rootCauses.ccMetric', { own: own.hardCcSeconds, enemy: enemy.hardCcSeconds }),
    detail: translateAnalyzer('rootCauses.lossCcDetail', {
      gap: ccGap.toFixed(0),
    }),
    impactScore: Math.min(60, applyOwnershipWeight(rawImpact, ownershipShare, -4)),
  }
}

function buildLoserAntiHealCause(
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
  durScale: number,
): MatchRootCause | null {
  const sustain = computeUncheckedSustainGap(enemy, own, durScale)
  if (!sustain)
    return null

  return {
    id: 'anti-heal-deficit',
    category: 'combat',
    severity: sustain.healGap >= Math.round(25000 * durScale)
      ? 'high'
      : 'medium',
    title: translateAnalyzer('rootCauses.lossAntiHealTitle'),
    metricLabel: translateAnalyzer('rootCauses.lossAntiHealMetric', {
      prevented: formatSharedNumber(own.healPrevented),
    }),
    detail: translateAnalyzer('rootCauses.lossAntiHealDetail', {
      enemyHeal: formatSharedNumber(enemy.playerHealing),
      gap: formatSharedNumber(sustain.healGap),
      ownPrevented: formatSharedNumber(own.healPrevented),
      pct: Math.round(sustain.antiHealRatio * 100),
    }),
    impactScore: sustain.impactScore,
  }
}

function buildLoserDeficits(params: TeamRootCauseParams): MatchRootCause[] {
  const { team, own, enemy, lanes, goldSources, turningPoint, scenario, peakLeadLoser, isBrawlMode, durationMin, ctx, ownership, catalog } = params
  const sign: 1 | -1 = team === 0
    ? 1
    : -1
  const durScale = clamp(durationMin / 30, 0.55, 1.35)
  const candidates: Array<MatchRootCause | null> = [
    buildLoserUnconvertedLeadCause(own, turningPoint, scenario, peakLeadLoser, isBrawlMode),
    buildLoserRosterBreakdownCause(ctx, catalog),
    buildLoserEconomyLeakCause(team, goldSources, own, enemy, sign, -ctx.pillarDelta.economy, ownership.economy, durScale),
    buildLoserTavernCause(own, enemy, -ctx.pillarDelta.survival, ownership.survival, durScale),
    buildLoserHardCcCause(own, enemy, -ctx.pillarDelta.utility, ownership.utility, durScale),
    buildLoserAntiHealCause(own, enemy, durScale),
  ]
  if (!isBrawlMode) {
    candidates.push(
      buildLoserObjectivesCause(own, enemy, -ctx.pillarDelta.objectives, ownership.objectives),
      buildLoserMidBossCause(own, enemy),
      buildLoserLaningCause(team, lanes, sign, -ctx.pillarDelta.laning),
    )
  }

  // Only fall back to non-comeback turning point when loser lacks >= 2 concrete failure modes
  return finalizeRootCauses(
    candidates,
    false,
    own,
    enemy,
    buildLoserTurningPointFallback(turningPoint, scenario),
  )
}

/**
 * Synthesizes asymmetric root causes for both teams in a single pass over ratings
 * and Laplace-smoothed pillar ownership shares.
 */
export function buildRootCausesByTeam(params: {
  teams: [TeamOverviewTotals, TeamOverviewTotals]
  lanes: MatchLaneSummary[]
  goldSources: TeamGoldSourceRow[]
  turningPoint: MatchTurningPoint | null
  scenario: MatchScenarioKind
  peakLeadLoser: number
  winningTeam: 0 | 1
  isBrawlMode: boolean
  durationMin: number
  ratings: PlayerPerformanceRating[]
  mvpAccountId: number | null
  catalog: DeadlockCatalog
}): [MatchRootCause[], MatchRootCause[]] {
  const { teams, lanes, goldSources, turningPoint, scenario, peakLeadLoser, winningTeam, isBrawlMode, durationMin, ratings, mvpAccountId, catalog } = params
  const losingTeam: 0 | 1 = winningTeam === 0
    ? 1
    : 0
  const winnerCtx = computeTeamBaselineContext(ratings, winningTeam, mvpAccountId)
  const loserCtx = computeTeamBaselineContext(ratings, losingTeam, mvpAccountId)
  const ownership = computePillarOwnershipShares(winnerCtx, loserCtx)

  const buildFor = (team: 0 | 1): MatchRootCause[] => {
    const isWinner = team === winningTeam
    const common: TeamRootCauseParams = {
      team,
      own: teams[team],
      enemy: teams[team === 0
        ? 1
        : 0],
      lanes,
      goldSources,
      turningPoint,
      scenario,
      peakLeadLoser,
      isBrawlMode,
      durationMin,
      ctx: isWinner
        ? winnerCtx
        : loserCtx,
      ownership: isWinner
        ? ownership.winner
        : ownership.loser,
      catalog,
    }
    return isWinner
      ? buildWinnerDrivers(common)
      : buildLoserDeficits(common)
  }

  return [
    buildFor(0),
    buildFor(1),
  ]
}
