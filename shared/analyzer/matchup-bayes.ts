import type {
  EnemyHeroItemStatEntry,
  ItemStatEntry,
  ItemWpaEntry,
  ItemWpaStateEntry,
  MatchContextSignals,
  MatchPlayer,
  NormalizedMatch,
  WpaGradeLabel,
} from '../types/deadlock'
import { SUMMARY_DAMAGE_SOURCE_NAMES } from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'

const STATE_WIN_PROB_BUCKETS: Record<MatchContextSignals['economyState'], ReadonlySet<number>> = {
  behind: new Set([10, 20, 30, 40]),
  even: new Set([40, 50]),
  ahead: new Set([50, 60, 70, 80]),
}

const DEFAULT_BAYES_PRIOR_K = 120
const DEFAULT_WPA_STATE_PRIOR = 80
const WPA_CONFOUNDER_MARGIN_PP = 0.35

function sumDealerDamageToTarget(
  dealer: NormalizedMatch['damageMatrix'][number],
  targetSlot: number,
): number {
  let total = 0
  for (const src of dealer.sources) {
    if ((src.statType !== 0 && src.statType !== 3) || !SUMMARY_DAMAGE_SOURCE_NAMES.has(src.sourceName))
      continue
    for (const tp of src.targets) {
      if (tp.targetSlot === targetSlot)
        total += tp.finalValue
    }
  }
  return total
}

function collectIncomingDamageBySlot(
  match: NormalizedMatch,
  targetSlot: number,
  enemySlots: ReadonlySet<number>,
): { damageBySlot: Map<number, number>, totalIncoming: number } {
  const damageBySlot = new Map<number, number>()
  let totalIncoming = 0

  for (const dealer of match.damageMatrix) {
    if (!enemySlots.has(dealer.dealerSlot))
      continue
    const dealt = sumDealerDamageToTarget(dealer, targetSlot)
    if (dealt <= 0)
      continue
    damageBySlot.set(dealer.dealerSlot, (damageBySlot.get(dealer.dealerSlot) ?? 0) + dealt)
    totalIncoming += dealt
  }

  return { damageBySlot, totalIncoming }
}

/**
 * Computes normalized match-importance weights per enemy heroId (summing to 1.0):
 * 55% share of pre-mitigation incoming damage dealt to `targetPlayer` + 45% share of enemy net worth.
 * Falls back cleanly to net worth / equal weights when `damageMatrix` is unavailable.
 */
export function computeEnemyThreatWeights(
  match: NormalizedMatch,
  targetPlayer: MatchPlayer,
): Map<number, number> {
  const enemies = match.players.filter(p => p.team !== targetPlayer.team)
  const weights = new Map<number, number>()
  if (enemies.length === 0)
    return weights

  const enemySlots = new Set(enemies.map(e => e.playerSlot))
  const { damageBySlot, totalIncoming } = collectIncomingDamageBySlot(match, targetPlayer.playerSlot, enemySlots)
  const totalEnemyNw = enemies.reduce((sum, e) => sum + Math.max(1000, e.netWorth), 0)
  const equalWeight = 1 / enemies.length
  let sumWeights = 0

  for (const enemy of enemies) {
    const nwShare = totalEnemyNw > 0
      ? Math.max(1000, enemy.netWorth) / totalEnemyNw
      : equalWeight
    const dmgShare = totalIncoming > 0
      ? (damageBySlot.get(enemy.playerSlot) ?? 0) / totalIncoming
      : nwShare
    const combined = totalIncoming > 0
      ? 0.55 * dmgShare + 0.45 * nwShare
      : 0.7 * nwShare + 0.3 * equalWeight
    weights.set(enemy.heroId, (weights.get(enemy.heroId) ?? 0) + combined)
    sumWeights += combined
  }

  if (sumWeights > 0) {
    for (const [heroId, w] of weights) {
      weights.set(heroId, w / sumWeights)
    }
  }
  return weights
}

/**
 * Indexes `itemStats(bucket="enemy_hero")` rows by `itemId -> Map<enemyHeroId, ItemStatEntry>`.
 */
export function indexEnemyBucketStats(
  rows: EnemyHeroItemStatEntry[],
): Map<number, Map<number, ItemStatEntry>> {
  const index = new Map<number, Map<number, ItemStatEntry>>()
  for (const row of rows) {
    let byEnemy = index.get(row.itemId)
    if (!byEnemy) {
      byEnemy = new Map<number, ItemStatEntry>()
      index.set(row.itemId, byEnemy)
    }
    byEnemy.set(row.enemyHeroId, row)
  }
  return index
}

interface EmpiricalBayesMatchupResult {
  vsDelta: number
  weightedWinRatePct: number | null
  totalMatches: number
  topCounteredEnemy: {
    enemyHeroId: number
    liftPct: number
    matches: number
  } | null
}

/**
 * Computes threat-weighted Empirical Bayes matchup lift across the specific enemy lineup:
 *   p_hat_e = (wins_e + K * p_0) / (matches_e + K)
 *   vsDelta = sum(w_e * (p_hat_e - p_0))
 * Eliminates small-sample explosions AND prevents popular enemies from drowning out key threats.
 */
export function computeEmpiricalBayesMatchupLift(params: {
  baseStat: ItemStatEntry | undefined
  perEnemyStats: Map<number, ItemStatEntry> | undefined
  enemyWeights: Map<number, number>
  priorStrengthK?: number
}): EmpiricalBayesMatchupResult {
  const { baseStat, perEnemyStats, enemyWeights, priorStrengthK = DEFAULT_BAYES_PRIOR_K } = params

  if (!baseStat || baseStat.matches <= 0 || !perEnemyStats || perEnemyStats.size === 0) {
    return {
      vsDelta: 0,
      weightedWinRatePct: null,
      totalMatches: 0,
      topCounteredEnemy: null,
    }
  }

  const p0 = (baseStat.wins + 10) / (baseStat.matches + 20)
  let deltaSum = 0
  let coveredWeight = 0
  let weightedWrSum = 0
  let totalMatches = 0
  let topEnemy: EmpiricalBayesMatchupResult['topCounteredEnemy'] = null

  for (const [enemyHeroId, weight] of enemyWeights) {
    const stat = perEnemyStats.get(enemyHeroId)
    if (!stat || stat.matches <= 0)
      continue

    const shrunkWr = (stat.wins + priorStrengthK * p0) / (stat.matches + priorStrengthK)
    const lift = shrunkWr - p0
    deltaSum += weight * lift
    weightedWrSum += weight * shrunkWr
    coveredWeight += weight
    totalMatches += stat.matches

    const liftPct = Number((lift * 100).toFixed(1))
    if (stat.matches >= 40 && liftPct >= 1.2 && (!topEnemy || liftPct > topEnemy.liftPct)) {
      topEnemy = { enemyHeroId, liftPct, matches: stat.matches }
    }
  }

  if (coveredWeight <= 0) {
    return {
      vsDelta: 0,
      weightedWinRatePct: null,
      totalMatches: 0,
      topCounteredEnemy: null,
    }
  }

  // Missing enemy matchups carry a zero-lift prior so adding positive evidence is strictly monotonic
  const weightedWinRatePct = Number(((weightedWrSum / coveredWeight) * 100).toFixed(1))

  return {
    vsDelta: clamp(deltaSum, -0.045, 0.045),
    weightedWinRatePct,
    totalMatches,
    topCounteredEnemy: topEnemy,
  }
}

export interface EffectiveWpaResult {
  effectiveWpaLow: number
  overallWpaLow: number
  stateWpaLow: number | null
  effectivePurchases: number
  stateEffectivePurchases: number
  grade: WpaGradeLabel
  usedStateConditioning: boolean
}

function poolStateBuckets(rows: ItemWpaStateEntry[]): {
  wpa: number
  se: number
  wpaLow: number
  effectivePurchases: number
} | null {
  let precisionSum = 0
  let weightedWpaSum = 0
  let totalEff = 0

  for (const row of rows) {
    if (row.effectivePurchases <= 0)
      continue
    const se = Math.max(0.25, row.standardError || 5)
    const prec = 1 / (se * se)
    precisionSum += prec
    weightedWpaSum += prec * row.wpa
    totalEff += row.effectivePurchases
  }

  if (precisionSum <= 0 || totalEff < 12)
    return null

  const pooledWpa = weightedWpaSum / precisionSum
  const pooledSe = Math.sqrt(1 / precisionSum)
  const wpaLow = pooledWpa - 1.96 * pooledSe - WPA_CONFOUNDER_MARGIN_PP

  return {
    wpa: pooledWpa,
    se: pooledSe,
    wpaLow,
    effectivePurchases: totalEff,
  }
}

/**
 * Pools `itemWpaStats(bucket="win_probability")` for the player's actual economy state
 * (`behind` / `even` / `ahead`) via inverse-variance weighting, then shrinks smoothly
 * toward the hero's overall `wpaLow` when state sample size is small.
 */
export function buildStateConditionedWpaMap(params: {
  overallWpa: ItemWpaEntry[]
  stateWpa: ItemWpaStateEntry[]
  economyState: MatchContextSignals['economyState']
  priorEffPurchases?: number
}): Map<number, EffectiveWpaResult> {
  const {
    overallWpa,
    stateWpa,
    economyState,
    priorEffPurchases = DEFAULT_WPA_STATE_PRIOR,
  } = params

  const allowedBuckets = STATE_WIN_PROB_BUCKETS[economyState]
  const stateByItem = new Map<number, ItemWpaStateEntry[]>()

  for (const row of stateWpa) {
    if (!allowedBuckets.has(row.bucket))
      continue
    let list = stateByItem.get(row.itemId)
    if (!list) {
      list = []
      stateByItem.set(row.itemId, list)
    }
    list.push(row)
  }

  const result = new Map<number, EffectiveWpaResult>()
  const overallById = new Map(overallWpa.map(w => [w.itemId, w]))

  for (const [itemId, overall] of overallById) {
    const matchingRows = stateByItem.get(itemId)
    const pooled = matchingRows
      ? poolStateBuckets(matchingRows)
      : null

    if (pooled) {
      const alpha = pooled.effectivePurchases / (pooled.effectivePurchases + priorEffPurchases)
      // Recover overall SE consistent with overall.wpaLow so effectiveWpaLow is continuous as alpha -> 0
      const overallSe = Math.max(0.25, (overall.wpa - overall.wpaLow - WPA_CONFOUNDER_MARGIN_PP) / 1.96)
      const shrunkWpa = alpha * pooled.wpa + (1 - alpha) * overall.wpa
      const shrunkSe = Math.hypot(alpha * pooled.se, (1 - alpha) * overallSe)
      const effectiveWpaLow = shrunkWpa - 1.96 * shrunkSe - WPA_CONFOUNDER_MARGIN_PP
      result.set(itemId, {
        effectiveWpaLow: Number(effectiveWpaLow.toFixed(2)),
        overallWpaLow: Number(overall.wpaLow.toFixed(2)),
        stateWpaLow: Number(pooled.wpaLow.toFixed(2)),
        effectivePurchases: overall.effectivePurchases,
        stateEffectivePurchases: Number(pooled.effectivePurchases.toFixed(1)),
        grade: overall.grade,
        usedStateConditioning: true,
      })
    }
    else {
      result.set(itemId, {
        effectiveWpaLow: Number(overall.wpaLow.toFixed(2)),
        overallWpaLow: Number(overall.wpaLow.toFixed(2)),
        stateWpaLow: null,
        effectivePurchases: overall.effectivePurchases,
        stateEffectivePurchases: 0,
        grade: overall.grade,
        usedStateConditioning: false,
      })
    }
  }

  return result
}
