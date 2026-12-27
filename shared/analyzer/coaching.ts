import type {
  AbilitiesCoachingSection,
  AbilityMaxFirstEntry,
  AbilityMaxFirstRanking,
  BuildEfficiencyBreakdown,
  BuildInsight,
  DeadlockCatalog,
  DeathMapPoint,
  EconomyCoachingSection,
  EconomyCurvePoint,
  LaningCoachingSection,
  MatchCoachingReport,
  MatchPlayer,
  MatchPlayerStatSnapshot,
  NormalizedMatch,
  PerformanceCurvePoint,
  PositioningCoachingSection,
  ThreatProfile,
} from '../types/deadlock'
import {
  BURST_DEATH_TTK_S,
  BURST_DEATH_WARN_COUNT,
  DEFAULT_MAP_RADIUS,
  LANE_PHASE_CUTOFF_S,
  MID_PHASE_CUTOFF_S,
  MIN_CURVE_POINT_SAMPLES,
  UNSPENT_AP_WARN,
} from '../constants/analysis-thresholds'
import { clamp, computeMedian } from '../utils/math'
import { formatCountRu, pluralizeRu } from '../utils/pluralize'
import { buildCoachingActionPlan } from './advice'

function preparePerformanceCurve(curve: PerformanceCurvePoint[]): PerformanceCurvePoint[] {
  if (curve.length === 0)
    return []
  const reliable = curve.filter(pt => pt.samples >= MIN_CURVE_POINT_SAMPLES)
  const source = reliable.length > 0
    ? reliable
    : curve
  return [...source].sort((a, b) => a.gameTimeS - b.gameTimeS)
}

function interpolateCurvePoint(
  sortedCurve: PerformanceCurvePoint[],
  targetTimeS: number,
): PerformanceCurvePoint | null {
  if (sortedCurve.length === 0)
    return null
  const clampedTimeS = clamp(targetTimeS, sortedCurve[0]!.gameTimeS, sortedCurve.at(-1)!.gameTimeS)

  let lower = sortedCurve[0]!
  let upper = sortedCurve.at(-1)!
  for (const pt of sortedCurve) {
    if (pt.gameTimeS <= clampedTimeS)
      lower = pt
    if (pt.gameTimeS >= clampedTimeS) {
      upper = pt
      break
    }
  }
  if (lower.gameTimeS === upper.gameTimeS)
    return lower

  const t = (clampedTimeS - lower.gameTimeS) / (upper.gameTimeS - lower.gameTimeS)
  const lerp = (a: number, b: number) => a + (b - a) * t
  const permBuffs = lower.permanentBuffsAvg !== null && upper.permanentBuffsAvg !== null
    ? lerp(lower.permanentBuffsAvg, upper.permanentBuffsAvg)
    : upper.permanentBuffsAvg ?? lower.permanentBuffsAvg

  return {
    gameTimeS: clampedTimeS,
    netWorthAvg: lerp(lower.netWorthAvg, upper.netWorthAvg),
    netWorthStd: lerp(lower.netWorthStd, upper.netWorthStd),
    creepKillsAvg: lerp(lower.creepKillsAvg, upper.creepKillsAvg),
    neutralKillsAvg: lerp(lower.neutralKillsAvg, upper.neutralKillsAvg),
    deniesAvg: lerp(lower.deniesAvg, upper.deniesAvg),
    playerDamageAvg: lerp(lower.playerDamageAvg, upper.playerDamageAvg),
    bossDamageAvg: lerp(lower.bossDamageAvg, upper.bossDamageAvg),
    deathsAvg: lerp(lower.deathsAvg, upper.deathsAvg),
    goldLaneCreepAvg: lerp(lower.goldLaneCreepAvg, upper.goldLaneCreepAvg),
    goldNeutralCreepAvg: lerp(lower.goldNeutralCreepAvg, upper.goldNeutralCreepAvg),
    goldBreakableAvg: lerp(lower.goldBreakableAvg, upper.goldBreakableAvg),
    goldBossAvg: lerp(lower.goldBossAvg, upper.goldBossAvg),
    permanentBuffsAvg: permBuffs,
    samples: Math.round(lerp(lower.samples, upper.samples)),
  }
}

function findSnapshotNearTime(
  snapshots: MatchPlayerStatSnapshot[] | undefined,
  targetS: number,
): MatchPlayerStatSnapshot | null {
  if (!snapshots || snapshots.length === 0)
    return null
  let best = snapshots[0]!
  let bestDist = Math.abs(best.timeStampS - targetS)
  for (const snap of snapshots) {
    const dist = Math.abs(snap.timeStampS - targetS)
    if (dist < bestDist) {
      best = snap
      bestDist = dist
    }
  }
  return bestDist <= 180
    ? best
    : null
}

function resolveLaningVerdict(
  laneDiffAt9m: number | null,
  earlyDeaths: number,
): LaningCoachingSection['verdict'] {
  if ((laneDiffAt9m !== null && laneDiffAt9m >= 650) || (earlyDeaths === 0 && (laneDiffAt9m ?? 0) >= 300))
    return 'won'
  if ((laneDiffAt9m !== null && laneDiffAt9m <= -650) || earlyDeaths >= 2)
    return 'lost'
  return 'even'
}

function formatLaningSummary(
  verdict: LaningCoachingSection['verdict'],
  laneDiffAt9m: number | null,
  earlyDeaths: number,
  csEfficiencyPct: number | null,
): string {
  if (verdict === 'won') {
    const diffText = laneDiffAt9m !== null
      ? ` (+${laneDiffAt9m.toLocaleString('ru-RU')} душ к 9:00)`
      : ''
    return `Уверенная линия${diffText}. Темп позволяет диктовать ранние ротации.`
  }
  if (verdict === 'lost') {
    const diffText = laneDiffAt9m !== null
      ? ` (${laneDiffAt9m.toLocaleString('ru-RU')} душ к 9:00)`
      : ''
    const deathsText = earlyDeaths >= 2
      ? `, ${formatCountRu(earlyDeaths, 'ранняя смерть', 'ранние смерти', 'ранних смертей')}`
      : ''
    return `Сложная стадия линии${diffText}${deathsText}. Важно снизить риск на волнах и добрать защитный T1.`
  }
  const csText = csEfficiencyPct !== null
    ? ` (${csEfficiencyPct}% добитых крипов)`
    : ''
  return `Ровная линия к 9:00${csText}.`
}

function computeLaningScore(
  laneDiffAt9m: number | null,
  csEfficiencyPct: number | null,
  earlyDeaths: number,
  deniesAt9m: number | null,
): number {
  let score = 68 - earlyDeaths * 9
  if (laneDiffAt9m !== null)
    score += clamp(laneDiffAt9m / 90, -22, 22)
  if (csEfficiencyPct !== null)
    score += clamp((csEfficiencyPct - 55) * 0.45, -14, 14)
  if (deniesAt9m !== null)
    score += Math.min(8, deniesAt9m * 1.5)
  return Math.round(clamp(score, 15, 100))
}

function buildLaningSection(
  match: NormalizedMatch,
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  curve: PerformanceCurvePoint[],
): { section: LaningCoachingSection, score: number } {
  const laneName = catalog.lanes?.[player.assignedLane]?.name
    ?? (player.assignedLane > 0
      ? `Линия #${player.assignedLane}`
      : 'Линия')

  const laneEnemies = player.assignedLane > 0
    ? match.players.filter(p => p.team !== player.team && p.assignedLane === player.assignedLane)
    : []
  const laneOpponents = laneEnemies.map(e => catalog.heroes[e.heroId]?.name ?? e.personaName)

  const snap9m = findSnapshotNearTime(player.statSnapshots, LANE_PHASE_CUTOFF_S)
  const netWorthAt9m = snap9m
    ? Math.round(snap9m.netWorth)
    : null

  const enemy9mValues = laneEnemies
    .map(e => findSnapshotNearTime(e.statSnapshots, LANE_PHASE_CUTOFF_S)?.netWorth)
    .filter((v): v is number => typeof v === 'number' && v > 0)
  const laneDiffAt9m = netWorthAt9m !== null && enemy9mValues.length > 0
    ? Math.round(netWorthAt9m - computeMedian(enemy9mValues))
    : null

  const bench9m = interpolateCurvePoint(curve, LANE_PHASE_CUTOFF_S)
  const benchNetWorthAt9m = bench9m
    ? Math.round(bench9m.netWorthAvg)
    : null

  const creepKillsAt9m = snap9m?.creepKills ?? null
  const possibleCreepsAt9m = snap9m && snap9m.possibleCreeps > 0
    ? snap9m.possibleCreeps
    : null
  const csEfficiencyPct = creepKillsAt9m !== null && possibleCreepsAt9m !== null
    ? Math.min(100, Math.round((creepKillsAt9m / possibleCreepsAt9m) * 100))
    : null
  const deniesAt9m = snap9m?.denies ?? null
  const earlyDeaths = (player.deathDetails ?? []).filter(d => d.gameTimeS <= LANE_PHASE_CUTOFF_S).length

  const verdict = resolveLaningVerdict(laneDiffAt9m, earlyDeaths)
  const score = computeLaningScore(laneDiffAt9m, csEfficiencyPct, earlyDeaths, deniesAt9m)
  const summary = formatLaningSummary(verdict, laneDiffAt9m, earlyDeaths, csEfficiencyPct)

  return {
    section: {
      laneName,
      laneOpponents,
      netWorthAt9m,
      laneDiffAt9m,
      benchNetWorthAt9m,
      creepKillsAt9m,
      possibleCreepsAt9m,
      csEfficiencyPct,
      deniesAt9m,
      earlyDeaths,
      verdict,
      summary,
    },
    score,
  }
}

function buildEconomyCurve(
  snapshots: MatchPlayerStatSnapshot[] | undefined,
  durationS: number,
  curve: PerformanceCurvePoint[],
): EconomyCurvePoint[] {
  if (!snapshots || snapshots.length === 0 || durationS <= 0)
    return []
  return snapshots.map((snap) => {
    const bench = interpolateCurvePoint(curve, snap.timeStampS)
    const benchNw = bench
      ? Math.round(bench.netWorthAvg)
      : null
    return {
      minute: Math.max(1, Math.round(snap.timeStampS / 60)),
      playerNw: Math.round(snap.netWorth),
      benchNw,
      diff: benchNw !== null
        ? Math.round(snap.netWorth - benchNw)
        : null,
    }
  })
}

function aggregateTopPermanentBuffs(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
): { count: number, topBuffs: EconomyCoachingSection['topBuffs'] } {
  const permBuffs = (player.buffs ?? []).filter(b => b.isPermanent)
  const count = permBuffs.reduce((sum, b) => sum + b.count, 0)
  const buffAgg = new Map<string, { label: string, count: number, totalValue: number }>()

  for (const buff of permBuffs) {
    const label = catalog.permanentBuffs?.[buff.type]?.buffTypeName
      ?? buff.type.replace(/_permanent_pickup(?:_lv\d)?/i, '').replace(/_/g, ' ')
    const existing = buffAgg.get(label)
    if (existing) {
      existing.count += buff.count
      existing.totalValue = Number((existing.totalValue + buff.totalStatValue).toFixed(1))
    }
    else {
      buffAgg.set(label, { label, count: buff.count, totalValue: buff.totalStatValue })
    }
  }

  return {
    count,
    topBuffs: [
      ...buffAgg.values(),
    ]
      .sort((a, b) => b.count - a.count)
      .slice(0, 4),
  }
}

function formatEconomySummary(soulsPerMin: number, benchSoulsPerMin: number | null): string {
  if (benchSoulsPerMin === null)
    return `Средний темп экономики: ${soulsPerMin.toLocaleString('ru-RU')} душ/мин.`
  const delta = soulsPerMin - benchSoulsPerMin
  if (delta >= 60)
    return `Сильный темп фарма: ${soulsPerMin.toLocaleString('ru-RU')} душ/мин (+${delta} к среднему на ранге).`
  if (delta <= -60)
    return `Темп фарма отстаёт на ${Math.abs(delta)} душ/мин от среднего на ранге (${benchSoulsPerMin.toLocaleString('ru-RU')}/мин).`
  return `Темп фарма на уровне ранга (${soulsPerMin.toLocaleString('ru-RU')} душ/мин).`
}

function computeLobbyUnspentMedians(
  match: NormalizedMatch,
  durationMin: number,
): { lobbyAvgUnspentSouls: number | null, lobbyAvgUnspentAp: number | null } {
  const soulsValues = match.players
    .map(p => p.customStats?.unspentGoldMinutes ?? 0)
    .filter(v => v > 0)
    .map(v => v / durationMin)
  const apValues = match.players
    .map(p => p.customStats?.unspentApMinutes ?? 0)
    .filter(v => v > 0)
    .map(v => v / durationMin)

  return {
    lobbyAvgUnspentSouls: soulsValues.length > 0
      ? Math.round(computeMedian(soulsValues))
      : null,
    lobbyAvgUnspentAp: apValues.length > 0
      ? Number(computeMedian(apValues).toFixed(1))
      : null,
  }
}

function buildEconomySection(
  match: NormalizedMatch,
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  curve: PerformanceCurvePoint[],
  lobbyAvgUnspentSouls: number | null,
): { section: EconomyCoachingSection, score: number } {
  const durationMin = Math.max(1, match.durationS / 60)
  const soulsPerMin = Math.round(player.netWorth / durationMin)
  const endBench = interpolateCurvePoint(curve, match.durationS)
  const benchSoulsPerMin = endBench
    ? Math.round(endBench.netWorthAvg / durationMin)
    : null
  const netWorthZScore = endBench && endBench.netWorthStd > 100
    ? Number(((player.netWorth - endBench.netWorthAvg) / endBench.netWorthStd).toFixed(2))
    : null

  const lastSnap = player.statSnapshots?.at(-1)
  const goldSources = {
    laneCreeps: (lastSnap?.goldLaneCreep ?? 0) + (lastSnap?.goldLaneCreepOrbs ?? 0),
    neutrals: lastSnap?.goldNeutralCreep ?? 0,
    killsAndAssists: (lastSnap?.goldPlayer ?? 0) + (lastSnap?.goldAssists ?? 0),
    objectives: lastSnap?.goldBoss ?? 0,
    breakablesAndUrn: (lastSnap?.goldBreakable ?? 0) + (lastSnap?.goldTreasure ?? 0),
    deathLoss: lastSnap?.goldDeathLoss ?? 0,
  }

  const rawUnspentGoldMin = player.customStats?.unspentGoldMinutes ?? 0
  const avgUnspentSouls = rawUnspentGoldMin > 0
    ? Math.round(rawUnspentGoldMin / durationMin)
    : null
  const { count: permanentBuffsCount, topBuffs } = aggregateTopPermanentBuffs(player, catalog)
  const benchPermanentBuffs = endBench?.permanentBuffsAvg !== null && endBench?.permanentBuffsAvg !== undefined
    ? Number(endBench.permanentBuffsAvg.toFixed(1))
    : null

  let score = 68
  if (netWorthZScore !== null)
    score += clamp(netWorthZScore * 16, -24, 24)
  if (avgUnspentSouls !== null) {
    const baseline = Math.max(2000, lobbyAvgUnspentSouls ?? 2000)
    if (avgUnspentSouls > baseline + 350)
      score -= clamp((avgUnspentSouls - baseline - 350) / 140, 0, 12)
  }
  if (benchPermanentBuffs !== null && benchPermanentBuffs >= 4)
    score += clamp((permanentBuffsCount - benchPermanentBuffs) * 1.4, -10, 10)
  score = Math.round(clamp(score, 15, 100))

  return {
    section: {
      soulsPerMin,
      benchSoulsPerMin,
      netWorthZScore,
      goldSources,
      avgUnspentSouls,
      lobbyAvgUnspentSouls,
      permanentBuffsCount,
      benchPermanentBuffs,
      topBuffs,
      curveComparison: buildEconomyCurve(player.statSnapshots, match.durationS, curve),
      summary: formatEconomySummary(soulsPerMin, benchSoulsPerMin),
    },
    score,
  }
}

function parsePlayerAbilityOrder(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
): {
  unlockOrder: AbilitiesCoachingSection['unlockOrder']
  maxedFirstAbilityId: number | null
  maxedFirstTimeS: number | null
} {
  const seenUnlock = new Set<number>()
  const unlockOrder: AbilitiesCoachingSection['unlockOrder'] = []
  let maxedFirstAbilityId: number | null = null
  let maxedFirstTimeS: number | null = null

  for (const step of player.abilityOrder ?? []) {
    const ab = catalog.abilities?.[step.abilityId]
    if (step.level === 1 && !seenUnlock.has(step.abilityId)) {
      seenUnlock.add(step.abilityId)
      unlockOrder.push({
        abilityId: step.abilityId,
        name: ab?.name ?? `Способность #${step.abilityId}`,
        image: ab?.image ?? '',
        gameTimeS: step.gameTimeS,
      })
    }
    if (step.level === 4 && maxedFirstAbilityId === null) {
      maxedFirstAbilityId = step.abilityId
      maxedFirstTimeS = step.gameTimeS
    }
  }

  return { unlockOrder, maxedFirstAbilityId, maxedFirstTimeS }
}

function formatAbilitiesSummary(
  maxedFirstName: string | null,
  maxedFirstAbilityId: number | null,
  metaBestMaxFirst: AbilityMaxFirstRanking | null,
  playerChoiceRow: AbilityMaxFirstRanking | null,
): string {
  if (!maxedFirstName)
    return 'Нет данных о порядке прокачки способностей в этом матче.'
  if (!metaBestMaxFirst)
    return `Первой до T3 прокачана "${maxedFirstName}".`
  if (maxedFirstAbilityId === metaBestMaxFirst.abilityId)
    return `Оптимальный первый макс: ${maxedFirstName} (${metaBestMaxFirst.winRatePct}% WR на ранге).`
  const choiceWr = playerChoiceRow
    ? ` (${playerChoiceRow.winRatePct}% WR)`
    : ''
  return `Первой замакшена "${maxedFirstName}"${choiceWr}, тогда как "${metaBestMaxFirst.name}" показывает ${metaBestMaxFirst.winRatePct}% WR.`
}

function buildAbilitiesSection(
  match: NormalizedMatch,
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  maxFirstStats: AbilityMaxFirstEntry[],
  lobbyAvgUnspentAp: number | null,
): { section: AbilitiesCoachingSection, score: number } {
  const durationMin = Math.max(1, match.durationS / 60)
  const { unlockOrder, maxedFirstAbilityId, maxedFirstTimeS } = parsePlayerAbilityOrder(player, catalog)

  const totalMetaMatches = maxFirstStats.reduce((sum, s) => sum + s.matches, 0)
  const maxFirstRankings: AbilityMaxFirstRanking[] = maxFirstStats
    .filter((entry): entry is AbilityMaxFirstEntry & { abilityId: number } =>
      entry.abilityId !== null && entry.matches >= 25,
    )
    .map((entry) => {
      const ab = catalog.abilities?.[entry.abilityId]
      return {
        abilityId: entry.abilityId,
        name: ab?.name ?? `Способность #${entry.abilityId}`,
        image: ab?.image ?? '',
        winRatePct: Number(((entry.wins / Math.max(1, entry.matches)) * 100).toFixed(1)),
        pickPct: totalMetaMatches > 0
          ? Number(((entry.matches / totalMetaMatches) * 100).toFixed(1))
          : 0,
        matches: entry.matches,
        isPlayerChoice: entry.abilityId === maxedFirstAbilityId,
      }
    })
    .sort((a, b) => b.winRatePct - a.winRatePct)

  const viableMeta = maxFirstRankings.filter(r => r.pickPct >= 8)
  const metaBestMaxFirst = viableMeta[0] ?? maxFirstRankings[0] ?? null
  const playerChoiceRow = maxFirstRankings.find(r => r.isPlayerChoice) ?? null
  const maxedFirstName = maxedFirstAbilityId !== null
    ? (catalog.abilities?.[maxedFirstAbilityId]?.name ?? `Способность #${maxedFirstAbilityId}`)
    : null
  const rawUnspentApMin = player.customStats?.unspentApMinutes ?? 0
  const avgUnspentAp = rawUnspentApMin > 0
    ? Number((rawUnspentApMin / durationMin).toFixed(1))
    : null

  let score = 74
  if (playerChoiceRow && metaBestMaxFirst) {
    const wrGap = metaBestMaxFirst.winRatePct - playerChoiceRow.winRatePct
    score += playerChoiceRow.abilityId === metaBestMaxFirst.abilityId
      ? 14
      : -clamp(wrGap * 3.5, 0, 22)
  }
  if (avgUnspentAp !== null && avgUnspentAp >= UNSPENT_AP_WARN) {
    const apBaseline = Math.max(1.8, lobbyAvgUnspentAp ?? 1.8)
    if (avgUnspentAp > apBaseline + 0.6)
      score -= clamp((avgUnspentAp - apBaseline - 0.6) * 6, 0, 12)
  }
  score = Math.round(clamp(score, 20, 100))

  return {
    section: {
      maxedFirstAbilityId,
      maxedFirstName,
      maxedFirstTimeS,
      unlockOrder: unlockOrder.slice(0, 4),
      metaBestMaxFirst,
      maxFirstRankings: maxFirstRankings.slice(0, 4),
      avgUnspentAp,
      lobbyAvgUnspentAp,
      summary: formatAbilitiesSummary(maxedFirstName, maxedFirstAbilityId, metaBestMaxFirst, playerChoiceRow),
    },
    score,
  }
}

function classifyDeathPhase(gameTimeS: number): 'lane' | 'mid' | 'late' {
  if (gameTimeS <= LANE_PHASE_CUTOFF_S)
    return 'lane'
  if (gameTimeS <= MID_PHASE_CUTOFF_S)
    return 'mid'
  return 'late'
}

function buildPositioningSection(
  match: NormalizedMatch,
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  curve: PerformanceCurvePoint[],
): { section: PositioningCoachingSection, score: number } {
  const deaths = player.deathDetails ?? []
  const totalDeaths = Math.max(player.deaths, deaths.length)
  const endBench = interpolateCurvePoint(curve, match.durationS)
  const benchDeaths = endBench
    ? Number(endBench.deathsAvg.toFixed(1))
    : null

  const playerBySlot = new Map(match.players.map(p => [p.playerSlot, p]))
  const mapRadius = catalog.map?.radius ?? DEFAULT_MAP_RADIUS
  const mapImage = catalog.map?.midImage || null

  let ttkSum = 0
  let ttkCount = 0
  let burstDeaths = 0
  let totalDeadTimeS = 0
  const deathsByPhase = { lane: 0, mid: 0, late: 0 }
  const deathPoints: DeathMapPoint[] = []

  deaths.forEach((d, idx) => {
    const phase = classifyDeathPhase(d.gameTimeS)
    deathsByPhase[phase] += 1
    totalDeadTimeS += d.deathDurationS
    if (d.timeToKillS > 0) {
      ttkSum += d.timeToKillS
      ttkCount += 1
    }
    const isBurst = d.timeToKillS > 0 && d.timeToKillS <= BURST_DEATH_TTK_S
    if (isBurst)
      burstDeaths += 1

    if (d.deathPos) {
      const killer = playerBySlot.get(d.killerSlot)
      const killerName = killer
        ? (catalog.heroes[killer.heroId]?.name ?? killer.personaName)
        : 'Противник'
      const xNorm = clamp((d.deathPos.x + mapRadius) / (2 * mapRadius), 0.04, 0.96)
      const yNorm = clamp(1 - (d.deathPos.y + mapRadius) / (2 * mapRadius), 0.04, 0.96)
      deathPoints.push({
        index: idx + 1,
        gameTimeS: d.gameTimeS,
        timeToKillS: d.timeToKillS,
        phase,
        killerName,
        xNorm: Number(xNorm.toFixed(4)),
        yNorm: Number(yNorm.toFixed(4)),
        isBurst,
      })
    }
  })

  const avgTimeToKillS = ttkCount > 0
    ? Number((ttkSum / ttkCount).toFixed(1))
    : null
  const deadTimeSharePct = match.durationS > 0
    ? Number(((totalDeadTimeS / match.durationS) * 100).toFixed(1))
    : 0

  let score = 74
  if (benchDeaths !== null)
    score += clamp((benchDeaths - totalDeaths) * 7.5, -26, 20)
  else score += clamp((6 - totalDeaths) * 6, -24, 18)
  if (burstDeaths >= BURST_DEATH_WARN_COUNT)
    score -= (burstDeaths - 2) * 5
  score = Math.round(clamp(score, 15, 100))

  const summary = burstDeaths >= BURST_DEATH_WARN_COUNT
    ? `${burstDeaths} из ${totalDeaths} ${pluralizeRu(totalDeaths, 'смерти', 'смертей', 'смертей')} быстрее ${BURST_DEATH_TTK_S} с (мгновенный фокус). Позиционирование и защитный слот критически повысят выживаемость.`
    : totalDeaths <= (benchDeaths ?? 5)
      ? `Хорошая выживаемость: ${formatCountRu(totalDeaths, 'смерть', 'смерти', 'смертей')}${avgTimeToKillS !== null
        ? `, средний TTK ${avgTimeToKillS} с`
        : ''}.`
      : `${formatCountRu(totalDeaths, 'смерть', 'смерти', 'смертей')} (${deadTimeSharePct}% матча в таверне). Важно сократить лишние выходы без команды в мид/лейтгейме.`

  return {
    section: {
      totalDeaths,
      benchDeaths,
      avgTimeToKillS,
      burstDeaths,
      totalDeadTimeS,
      deadTimeSharePct,
      deathsByPhase,
      parrySuccess: player.customStats?.parrySuccess ?? 0,
      parryMiss: player.customStats?.parryMiss ?? 0,
      heroHitRatePct: player.customStats?.heroHitRatePct ?? null,
      headshotRatePct: player.customStats?.headshotRatePct ?? null,
      mapRadius: deathPoints.length > 0
        ? mapRadius
        : null,
      mapImage,
      deathPoints,
      summary,
    },
    score,
  }
}

/**
 * Synthesizes a 5-dimensional coaching report (Laning, Economy, Abilities, Positioning, Build)
 * with a unified, prioritized Top-3 concrete action plan explaining how to improve next match.
 */
export function buildMatchCoachingReport(params: {
  match: NormalizedMatch
  targetPlayer: MatchPlayer
  catalog: DeadlockCatalog
  threatProfile: ThreatProfile
  insights: BuildInsight[]
  buildAlignmentScore: number
  efficiencyBreakdown?: BuildEfficiencyBreakdown
  performanceCurve?: PerformanceCurvePoint[]
  abilityMaxFirstStats?: AbilityMaxFirstEntry[]
}): MatchCoachingReport {
  const {
    match,
    targetPlayer,
    catalog,
    threatProfile,
    insights,
    buildAlignmentScore,
    efficiencyBreakdown,
    performanceCurve = [],
    abilityMaxFirstStats = [],
  } = params

  const durationMin = Math.max(1, match.durationS / 60)
  const { lobbyAvgUnspentSouls, lobbyAvgUnspentAp } = computeLobbyUnspentMedians(match, durationMin)
  const preparedCurve = preparePerformanceCurve(performanceCurve)

  const laningRes = buildLaningSection(match, targetPlayer, catalog, preparedCurve)
  const economyRes = buildEconomySection(match, targetPlayer, catalog, preparedCurve, lobbyAvgUnspentSouls)
  const abilitiesRes = buildAbilitiesSection(match, targetPlayer, catalog, abilityMaxFirstStats, lobbyAvgUnspentAp)
  const positioningRes = buildPositioningSection(match, targetPlayer, catalog, preparedCurve)

  const topActions = buildCoachingActionPlan({
    laning: laningRes.section,
    economy: economyRes.section,
    abilities: abilitiesRes.section,
    positioning: positioningRes.section,
    threatProfile,
    insights,
    buildAlignmentScore,
    efficiencyBreakdown,
  })

  const overall = Math.round(
    laningRes.score * 0.2
    + economyRes.score * 0.22
    + abilitiesRes.score * 0.13
    + positioningRes.score * 0.2
    + buildAlignmentScore * 0.25,
  )

  return {
    topActions,
    scores: {
      laning: laningRes.score,
      economy: economyRes.score,
      abilities: abilitiesRes.score,
      positioning: positioningRes.score,
      build: buildAlignmentScore,
      overall,
    },
    laning: laningRes.section,
    economy: economyRes.section,
    abilities: abilitiesRes.section,
    positioning: positioningRes.section,
    usedPerformanceCurve: performanceCurve.length > 0,
    usedAbilityStats: abilityMaxFirstStats.length > 0,
  }
}
