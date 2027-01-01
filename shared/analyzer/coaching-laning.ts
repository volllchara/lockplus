import type {
  DeadlockCatalog,
  LaneMatchupBenchmark,
  LaningCoachingSection,
  MatchPlayer,
  MatchPlayerStatSnapshot,
  NormalizedMatch,
  PerformanceCurvePoint,
} from '../types/deadlock'
import { LANE_PHASE_CUTOFF_S, SUMMARY_DAMAGE_SOURCE_NAMES } from '../constants/analysis-thresholds'
import { formatSharedNumber, translateAnalyzer } from '../i18n'
import { clamp, computeMedian, lerp } from '../utils/math'
import { findBracketingSnapshots } from './player-helpers'

function ensureSortedSnapshots(snapshots: MatchPlayerStatSnapshot[]): MatchPlayerStatSnapshot[] {
  for (let i = 1; i < snapshots.length; i++) {
    if (snapshots[i]!.timeStampS < snapshots[i - 1]!.timeStampS)
      return [...snapshots].sort((a, b) => a.timeStampS - b.timeStampS)
  }
  return snapshots
}

/**
 * Interpolates a player's cumulative stat snapshot strictly to `targetS` (e.g. 540s = 9:00),
 * avoiding the ±180s timestamp mismatch between different players and benchmarks.
 */
export function interpolateSnapshotAtTime(
  snapshots: MatchPlayerStatSnapshot[] | undefined,
  targetS: number,
): MatchPlayerStatSnapshot | null {
  if (!snapshots || snapshots.length === 0)
    return null

  const sorted = ensureSortedSnapshots(snapshots)
  const { lower, upper } = findBracketingSnapshots(sorted, targetS)

  if (lower && upper) {
    if (lower.timeStampS === upper.timeStampS)
      return lower
    if (upper.timeStampS - lower.timeStampS > 420)
      return null
    const t = (targetS - lower.timeStampS) / (upper.timeStampS - lower.timeStampS)
    return {
      ...lower,
      timeStampS: targetS,
      netWorth: lerp(lower.netWorth, upper.netWorth, t),
      creepKills: Math.round(lerp(lower.creepKills, upper.creepKills, t)),
      neutralKills: Math.round(lerp(lower.neutralKills, upper.neutralKills, t)),
      possibleCreeps: Math.round(lerp(lower.possibleCreeps, upper.possibleCreeps, t)),
      denies: Math.round(lerp(lower.denies, upper.denies, t)),
      goldLaneCreep: lerp(lower.goldLaneCreep, upper.goldLaneCreep, t),
      goldLaneCreepOrbs: lerp(lower.goldLaneCreepOrbs, upper.goldLaneCreepOrbs, t),
      goldNeutralCreep: lerp(lower.goldNeutralCreep, upper.goldNeutralCreep, t),
      goldPlayer: lerp(lower.goldPlayer, upper.goldPlayer, t),
      goldBoss: lerp(lower.goldBoss, upper.goldBoss, t),
      goldDeathLoss: lerp(lower.goldDeathLoss, upper.goldDeathLoss, t),
    }
  }

  const nearest = lower ?? upper
  if (!nearest || Math.abs(nearest.timeStampS - targetS) > 90)
    return null
  return nearest
}

function resolveEnemyLaneForTarget(
  targetSlot: number,
  playerSlot: number,
  isPlayerDealing: boolean,
  enemyDealer: MatchPlayer | undefined,
  enemyBySlot: Map<number, MatchPlayer>,
): number | undefined {
  if (isPlayerDealing)
    return enemyBySlot.get(targetSlot)?.assignedLane
  if (targetSlot === playerSlot)
    return enemyDealer?.assignedLane
  return undefined
}

function accumulateDealerLaneDamage(
  dealer: NormalizedMatch['damageMatrix'][number],
  playerSlot: number,
  enemyBySlot: Map<number, MatchPlayer>,
  dmgByEnemyLane: Map<number, number>,
): number {
  const isPlayerDealing = dealer.dealerSlot === playerSlot
  const enemyDealer = enemyBySlot.get(dealer.dealerSlot)
  if (!isPlayerDealing && !enemyDealer)
    return 0

  const summarySources = dealer.sources.filter(
    src => src.statType === 0 && SUMMARY_DAMAGE_SOURCE_NAMES.has(src.sourceName),
  )
  const sources = summarySources.length > 0
    ? summarySources
    : dealer.sources.filter(src => src.statType === 0)

  let added = 0
  for (const src of sources) {
    for (const tp of src.targets) {
      const val = tp.laneValue ?? 0
      const enemyLane = val > 0
        ? resolveEnemyLaneForTarget(tp.targetSlot, playerSlot, isPlayerDealing, enemyDealer, enemyBySlot)
        : undefined
      if (!enemyLane)
        continue
      dmgByEnemyLane.set(enemyLane, (dmgByEnemyLane.get(enemyLane) ?? 0) + val)
      added += val
    }
  }
  return added
}

/**
 * Detects an early-game lane swap (0-9m) by checking which enemy `assignedLane`
 * accounted for the vast majority of the player's early damage exchanges.
 */
function detectEffectiveLane(
  match: NormalizedMatch,
  player: MatchPlayer,
): { effectiveLane: number, laneSwapped: boolean } {
  const assigned = player.assignedLane
  if (assigned <= 0 || match.damageMatrix.length === 0)
    return { effectiveLane: assigned, laneSwapped: false }

  const enemyBySlot = new Map<number, MatchPlayer>()
  for (const p of match.players) {
    if (p.team !== player.team && p.assignedLane > 0)
      enemyBySlot.set(p.playerSlot, p)
  }

  const dmgByEnemyLane = new Map<number, number>()
  let totalLaneDmg = 0
  for (const dealer of match.damageMatrix)
    totalLaneDmg += accumulateDealerLaneDamage(dealer, player.playerSlot, enemyBySlot, dmgByEnemyLane)

  if (totalLaneDmg < 1200)
    return { effectiveLane: assigned, laneSwapped: false }

  let topLane = assigned
  let topDmg = 0
  for (const [lane, dmg] of dmgByEnemyLane) {
    if (dmg > topDmg) {
      topLane = lane
      topDmg = dmg
    }
  }

  const assignedDmg = dmgByEnemyLane.get(assigned) ?? 0
  const isSwapped = topLane !== assigned && topDmg / totalLaneDmg >= 0.65 && assignedDmg / totalLaneDmg <= 0.2
  return {
    effectiveLane: isSwapped
      ? topLane
      : assigned,
    laneSwapped: isSwapped,
  }
}

/**
 * Safely maps Deadlock `assigned_lane` (1, 4, 6 on 3-lane map) to `objectives.team_objective`
 * lane index (1, 3, 4 on 3-lane map; Lane 2 is unused).
 */
export function resolveObjectiveLaneForAssignedLane(
  match: NormalizedMatch,
  assignedLane: number,
): number | null {
  if (assignedLane <= 0)
    return null

  const activePlayerLanes = [
    ...new Set(match.players.map(p => p.assignedLane).filter(l => l > 0)),
  ].sort((a, b) => a - b)

  const objectiveLanes = [
    ...new Set(
      (match.objectives ?? [])
        .filter(o => o.kind === 'guardian' && o.lane !== null)
        .map(o => o.lane!),
    ),
  ].sort((a, b) => a - b)

  if (activePlayerLanes.length === objectiveLanes.length && activePlayerLanes.length > 0) {
    const idx = activePlayerLanes.indexOf(assignedLane)
    if (idx >= 0)
      return objectiveLanes[idx]!
  }

  if (assignedLane === 1)
    return 1
  if (assignedLane === 4)
    return 3
  if (assignedLane === 6)
    return 4
  return null
}

export function resolveGuardianOutcome(
  match: NormalizedMatch,
  playerTeam: 0 | 1,
  effectiveLane: number,
): { outcome: LaningCoachingSection['guardianOutcome'], eventTimeS: number | null } {
  const objLane = resolveObjectiveLaneForAssignedLane(match, effectiveLane)
  if (objLane === null || !match.objectives || match.objectives.length === 0)
    return { outcome: null, eventTimeS: null }

  const allyGuardian = match.objectives.find(
    o => o.kind === 'guardian' && o.lane === objLane && o.team === playerTeam,
  )
  const enemyGuardian = match.objectives.find(
    o => o.kind === 'guardian' && o.lane === objLane && o.team !== playerTeam,
  )

  const allyLostS = allyGuardian && allyGuardian.destroyedTimeS > 0
    ? allyGuardian.destroyedTimeS
    : null
  const enemyTakenS = enemyGuardian && enemyGuardian.destroyedTimeS > 0
    ? enemyGuardian.destroyedTimeS
    : null

  const laneWindowS = LANE_PHASE_CUTOFF_S + 180 // Up to 12:00 counts as laning tower race
  const validAllyLost = allyLostS !== null && allyLostS <= laneWindowS
    ? allyLostS
    : null
  const validEnemyTaken = enemyTakenS !== null && enemyTakenS <= laneWindowS
    ? enemyTakenS
    : null

  if (validEnemyTaken !== null && validAllyLost !== null && validEnemyTaken === validAllyLost)
    return { outcome: null, eventTimeS: validEnemyTaken }
  if (validEnemyTaken !== null && (validAllyLost === null || validEnemyTaken < validAllyLost))
    return { outcome: 'destroyed_first', eventTimeS: validEnemyTaken }
  if (validAllyLost !== null && (validEnemyTaken === null || validAllyLost < validEnemyTaken))
    return { outcome: 'lost_first', eventTimeS: validAllyLost }
  return { outcome: 'intact', eventTimeS: null }
}

function resolveLaningVerdict(
  adjustedLaneDiff: number | null,
  earlyDeaths: number,
  guardianOutcome: LaningCoachingSection['guardianOutcome'],
): LaningCoachingSection['verdict'] {
  const guardianBonus = guardianOutcome === 'destroyed_first'
    ? 250
    : guardianOutcome === 'lost_first'
      ? -250
      : 0
  const effectiveDiff = adjustedLaneDiff !== null
    ? adjustedLaneDiff + guardianBonus
    : null

  if (
    earlyDeaths <= 2
    && ((effectiveDiff !== null && effectiveDiff >= 650) || (earlyDeaths === 0 && (effectiveDiff ?? 0) >= 350))
  ) {
    return 'won'
  }
  if ((effectiveDiff !== null && effectiveDiff <= -650) || (earlyDeaths >= 2 && (effectiveDiff ?? 0) < 350))
    return 'lost'
  return 'even'
}

function formatSignedSouls(diff: number): string {
  const sign = diff >= 0
    ? '+'
    : ''
  return `${sign}${formatSharedNumber(diff)}`
}

function formatLaningSummary(params: {
  verdict: LaningCoachingSection['verdict']
  laneDiffAt9m: number | null
  expectedMatchupDiff: number | null
  earlyDeaths: number
  laneGoldAt9m: number | null
  benchLaneGoldAt9m: number | null
  laneSwapped: boolean
}): string {
  const {
    verdict,
    laneDiffAt9m,
    expectedMatchupDiff,
    earlyDeaths,
    laneGoldAt9m,
    benchLaneGoldAt9m,
    laneSwapped,
  } = params
  const swapSuffix = laneSwapped
    ? translateAnalyzer('coaching.laningSwapSuffix')
    : ''
  const matchupNote = expectedMatchupDiff !== null && Math.abs(expectedMatchupDiff) >= 300
    ? translateAnalyzer('coaching.laningMatchupNote', {
        diff: formatSignedSouls(Math.round(expectedMatchupDiff / 2)),
      })
    : ''

  if (verdict === 'won') {
    const diffText = laneDiffAt9m !== null
      ? translateAnalyzer('coaching.laningDiffText', {
          diff: formatSignedSouls(laneDiffAt9m),
        })
      : ''
    return translateAnalyzer('coaching.laningWon', {
      diff: diffText,
      matchup: matchupNote,
      swap: swapSuffix,
    })
  }
  if (verdict === 'lost') {
    const diffText = laneDiffAt9m !== null
      ? translateAnalyzer('coaching.laningDiffText', {
          diff: formatSignedSouls(laneDiffAt9m),
        })
      : ''
    const deathsText = earlyDeaths >= 2
      ? translateAnalyzer('advice.actions.earlyDeathsPrefix', {
          count: formatSharedNumber(earlyDeaths),
        }, earlyDeaths)
      : ''
    return translateAnalyzer('coaching.laningLost', {
      diff: diffText,
      deaths: deathsText,
      swap: swapSuffix,
    })
  }
  if (laneGoldAt9m !== null && benchLaneGoldAt9m !== null && benchLaneGoldAt9m > 0) {
    const goldRatioPct = Math.round((laneGoldAt9m / benchLaneGoldAt9m) * 100)
    return translateAnalyzer('coaching.laningEvenPct', {
      pct: goldRatioPct,
      swap: swapSuffix,
    })
  }
  return translateAnalyzer('coaching.laningEven', { swap: swapSuffix })
}

function computeLaningScore(params: {
  adjustedLaneDiff: number | null
  laneGoldAt9m: number | null
  benchLaneGoldAt9m: number | null
  earlyDeaths: number
  deniesAt9m: number | null
  guardianOutcome: LaningCoachingSection['guardianOutcome']
}): number {
  const {
    adjustedLaneDiff,
    laneGoldAt9m,
    benchLaneGoldAt9m,
    earlyDeaths,
    deniesAt9m,
    guardianOutcome,
  } = params

  let score = 68 - earlyDeaths * 9
  if (adjustedLaneDiff !== null)
    score += clamp(adjustedLaneDiff / 90, -20, 20)
  if (laneGoldAt9m !== null && benchLaneGoldAt9m !== null && benchLaneGoldAt9m >= 1500) {
    const goldRatio = (laneGoldAt9m - benchLaneGoldAt9m) / benchLaneGoldAt9m
    score += clamp(goldRatio * 34, -14, 14)
  }
  if (deniesAt9m !== null)
    score += Math.min(8, deniesAt9m * 1.4)
  if (guardianOutcome === 'destroyed_first')
    score += 5
  else if (guardianOutcome === 'lost_first')
    score -= 5

  return Math.round(clamp(score, 15, 100))
}

function extractLaneWaveMetrics(
  snap9m: MatchPlayerStatSnapshot | null,
  bench9m: PerformanceCurvePoint | null,
): {
  netWorthAt9m: number | null
  benchNetWorthAt9m: number | null
  laneGoldAt9m: number | null
  benchLaneGoldAt9m: number | null
  creepKillsAt9m: number | null
  benchCreepKillsAt9m: number | null
  possibleCreepsAt9m: number | null
  csEfficiencyPct: number | null
  deniesAt9m: number | null
} {
  const netWorthAt9m = snap9m
    ? Math.round(snap9m.netWorth)
    : null
  const benchNetWorthAt9m = bench9m
    ? Math.round(bench9m.netWorthAvg)
    : null
  const laneGoldAt9m = snap9m
    ? Math.round(snap9m.goldLaneCreep + snap9m.goldLaneCreepOrbs)
    : null
  const benchLaneGoldAt9m = bench9m && bench9m.goldLaneCreepAvg > 0
    ? Math.round(bench9m.goldLaneCreepAvg + (bench9m.goldLaneCreepOrbsAvg ?? 0))
    : null
  const creepKillsAt9m = snap9m?.creepKills ?? null
  const benchCreepKillsAt9m = bench9m
    ? Math.round(bench9m.creepKillsAvg)
    : null
  const possibleCreepsAt9m = snap9m && snap9m.possibleCreeps > 0
    ? snap9m.possibleCreeps
    : null
  const csEfficiencyPct = creepKillsAt9m !== null && possibleCreepsAt9m !== null
    ? Math.min(100, Math.round((creepKillsAt9m / possibleCreepsAt9m) * 100))
    : null
  const deniesAt9m = snap9m?.denies ?? null

  return {
    netWorthAt9m,
    benchNetWorthAt9m,
    laneGoldAt9m,
    benchLaneGoldAt9m,
    creepKillsAt9m,
    benchCreepKillsAt9m,
    possibleCreepsAt9m,
    csEfficiencyPct,
    deniesAt9m,
  }
}

function inferLaneFromEarlyPaths(
  match: NormalizedMatch,
  player: MatchPlayer,
): number | null {
  const paths = match.matchPaths
  if (!paths || paths.stepS <= 0 || paths.players.length === 0)
    return null

  const activeLanes = [
    ...new Set(match.players.map(p => p.assignedLane).filter(l => l > 0)),
  ].sort((a, b) => a - b)
  if (activeLanes.length < 2)
    return null

  // Compute median early xNorm (60s..420s, excluding base yNorm > 0.86 / < 0.14) per player
  const startIdx = Math.max(1, Math.floor(60 / paths.stepS))
  const endIdx = Math.floor(420 / paths.stepS)
  const playerTrack = paths.players.find(tp => tp.playerSlot === player.playerSlot)
  if (!playerTrack)
    return null

  const xs: number[] = []
  for (let i = startIdx; i <= Math.min(endIdx, playerTrack.samples.length - 1); i++) {
    const sample = playerTrack.samples[i]
    if (!sample || sample[2] === 0)
      continue
    const yNorm = sample[1] / 1000
    if (yNorm < 0.14 || yNorm > 0.86)
      continue
    xs.push(sample[0] / 1000)
  }
  if (xs.length < 6)
    return null

  const medX = computeMedian(xs)
  // On Deadlock's 3-lane map (left/mid/right), lane IDs are ordered left-to-right by sorted lane index
  const idx = Math.min(activeLanes.length - 1, Math.max(0, Math.floor(medX * activeLanes.length)))
  return activeLanes[idx] ?? null
}

function resolveSpatialLaneMap(match: NormalizedMatch): Map<number, number> | null {
  const pathCountByTeam = { 0: 0, 1: 0 }
  const pathLaneByAccount = new Map<number, number>()

  for (const p of match.players) {
    const pathLane = inferLaneFromEarlyPaths(match, p)
    if (pathLane !== null) {
      pathLaneByAccount.set(p.accountId, pathLane)
      pathCountByTeam[p.team] += 1
    }
  }

  if (pathCountByTeam[0] < 4 || pathCountByTeam[1] < 4)
    return null

  const map = new Map<number, number>()
  for (const p of match.players)
    map.set(p.accountId, pathLaneByAccount.get(p.accountId) ?? p.assignedLane)
  return map
}

function resolveDamageMatrixLaneMap(match: NormalizedMatch): Map<number, number> {
  const rawResults = new Map<number, { effectiveLane: number, laneSwapped: boolean }>()
  const swappedByTeam: Record<0 | 1, number> = { 0: 0, 1: 0 }

  for (const p of match.players) {
    const res = detectEffectiveLane(match, p)
    rawResults.set(p.accountId, res)
    if (res.laneSwapped)
      swappedByTeam[p.team] += 1
  }

  // If both teams show symmetric swaps in damage-matrix-only mode, keep Team 0 anchored to assignedLane
  // so stationary players and swappers pair accurately instead of cross-inverting both sides.
  const crossInversionSuspected = swappedByTeam[0] >= 2 && swappedByTeam[1] >= 2 && swappedByTeam[0] === swappedByTeam[1]
  const map = new Map<number, number>()
  for (const p of match.players) {
    if (crossInversionSuspected && p.team === 0) {
      map.set(p.accountId, p.assignedLane)
      continue
    }
    const res = rawResults.get(p.accountId)
    map.set(
      p.accountId,
      res && res.effectiveLane > 0
        ? res.effectiveLane
        : p.assignedLane,
    )
  }
  return map
}

/**
 * Resolves the effective early-game lane (`0-9m`) for every player in the match once,
 * preferring early spatial trajectory corridors (`matchPaths`, immune to mutual enemy swap paradox)
 * and falling back cleanly to damage-matrix swap detection when path data is absent.
 */
export function computeEffectiveLaneMap(match: NormalizedMatch): Map<number, number> {
  return resolveSpatialLaneMap(match) ?? resolveDamageMatrixLaneMap(match)
}

export function buildLaningSection(params: {
  match: NormalizedMatch
  player: MatchPlayer
  catalog: DeadlockCatalog
  bench9m: PerformanceCurvePoint | null
  laneMatchupBenchmark?: LaneMatchupBenchmark | null
}): { section: LaningCoachingSection, score: number } {
  const { match, player, catalog, bench9m, laneMatchupBenchmark } = params
  const isBrawlMode = match.gameMode === 4
  if (isBrawlMode || match.durationS < LANE_PHASE_CUTOFF_S) {
    return {
      section: {
        laneName: isBrawlMode
          ? 'Street Brawl'
          : translateAnalyzer('coaching.laneGeneric'),
        laneOpponents: [],
        laneSwapped: false,
        netWorthAt9m: null,
        laneDiffAt9m: null,
        expectedMatchupDiff: null,
        benchNetWorthAt9m: null,
        laneGoldAt9m: null,
        benchLaneGoldAt9m: null,
        creepKillsAt9m: null,
        benchCreepKillsAt9m: null,
        possibleCreepsAt9m: null,
        csEfficiencyPct: null,
        deniesAt9m: null,
        earlyDeaths: 0,
        guardianOutcome: null,
        guardianEventTimeS: null,
        verdict: 'even',
        summary: isBrawlMode
          ? translateAnalyzer('coaching.laningBrawlSummary')
          : translateAnalyzer('coaching.laningShortMatchSummary'),
      },
      score: 68,
    }
  }

  const effectiveLaneByAccount = computeEffectiveLaneMap(match)
  const effectiveLane = effectiveLaneByAccount.get(player.accountId) ?? player.assignedLane
  const laneSwapped = effectiveLane !== player.assignedLane
  const laneName = catalog.lanes?.[effectiveLane]?.name
    ?? (effectiveLane > 0
      ? translateAnalyzer('matchOverview.laneFallback', { lane: effectiveLane })
      : translateAnalyzer('coaching.laneGeneric'))

  const laneEnemies = effectiveLane > 0
    ? match.players.filter((p) => {
        if (p.team === player.team)
          return false
        const enemyLane = effectiveLaneByAccount.get(p.accountId) ?? p.assignedLane
        return enemyLane === effectiveLane
      })
    : []
  const laneOpponents = laneEnemies.map(e => catalog.heroes[e.heroId]?.name ?? e.personaName)

  const snap9m = interpolateSnapshotAtTime(player.statSnapshots, LANE_PHASE_CUTOFF_S)
  const wave = extractLaneWaveMetrics(snap9m, bench9m)

  const enemy9mValues = laneEnemies
    .map(e => interpolateSnapshotAtTime(e.statSnapshots, LANE_PHASE_CUTOFF_S)?.netWorth)
    .filter((v): v is number => typeof v === 'number' && v > 0)
  const laneDiffAt9m = wave.netWorthAt9m !== null && enemy9mValues.length > 0
    ? Math.round(wave.netWorthAt9m - computeMedian(enemy9mValues))
    : null

  const expectedMatchupDiff = !laneSwapped && laneMatchupBenchmark
    ? laneMatchupBenchmark.expectedNetWorthDiff
    : null
  const adjustedLaneDiff = laneDiffAt9m !== null && expectedMatchupDiff !== null
    ? Math.round(laneDiffAt9m - clamp(expectedMatchupDiff / 2, -900, 900))
    : laneDiffAt9m

  const earlyDeaths = (player.deathDetails ?? []).filter(d => d.gameTimeS <= LANE_PHASE_CUTOFF_S).length
  const { outcome: guardianOutcome, eventTimeS: guardianEventTimeS } = resolveGuardianOutcome(
    match,
    player.team,
    effectiveLane,
  )

  const verdict = resolveLaningVerdict(adjustedLaneDiff, earlyDeaths, guardianOutcome)
  const score = computeLaningScore({
    adjustedLaneDiff,
    laneGoldAt9m: wave.laneGoldAt9m,
    benchLaneGoldAt9m: wave.benchLaneGoldAt9m,
    earlyDeaths,
    deniesAt9m: wave.deniesAt9m,
    guardianOutcome,
  })
  const summary = formatLaningSummary({
    verdict,
    laneDiffAt9m,
    expectedMatchupDiff,
    earlyDeaths,
    laneGoldAt9m: wave.laneGoldAt9m,
    benchLaneGoldAt9m: wave.benchLaneGoldAt9m,
    laneSwapped,
  })

  return {
    section: {
      laneName,
      laneOpponents,
      laneSwapped,
      ...wave,
      laneDiffAt9m,
      expectedMatchupDiff,
      earlyDeaths,
      guardianOutcome,
      guardianEventTimeS,
      verdict,
      summary,
    },
    score,
  }
}
