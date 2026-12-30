import type {
  DeadlockCatalog,
  HeroRoleBenchmark,
  MatchLaneSummary,
  MatchOverviewSummary,
  MatchPlayer,
  MatchPlayerStatSnapshot,
  MatchRootCause,
  MatchScenarioKind,
  MatchTimelineEvent,
  MatchTimelinePoint,
  MatchTurningPoint,
  NormalizedMatch,
  TeamGoldSourceRow,
  TeamOverviewTotals,
} from '../types/deadlock'
import { DEFAULT_MAP_RADIUS, LANE_PHASE_CUTOFF_S, MID_PHASE_CUTOFF_S } from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'
import { formatCountRu } from '../utils/pluralize'
import { formatDurationShort } from '../utils/time'
import { extractPlayerGoldSources, overlapsEnemyMidBossKill } from './coaching'
import { computeEffectiveLaneMap, interpolateSnapshotAtTime, resolveGuardianOutcome } from './coaching-laning'
import { computeMatchPlayerRatings, computePlayerHardCcSecondsMap } from './match-ratings'

function formatTeamLabel(team: 0 | 1): string {
  return team === 0
    ? 'Hidden King'
    : 'Archmother'
}

function findBracketingSnapshots(
  snapshots: MatchPlayerStatSnapshot[],
  targetS: number,
): { lower: MatchPlayerStatSnapshot | null, upper: MatchPlayerStatSnapshot | null } {
  let lower: MatchPlayerStatSnapshot | null = null
  let upper: MatchPlayerStatSnapshot | null = null
  for (const snap of snapshots) {
    if (snap.timeStampS <= targetS && (!lower || snap.timeStampS >= lower.timeStampS))
      lower = snap
    if (snap.timeStampS >= targetS && (!upper || snap.timeStampS <= upper.timeStampS))
      upper = snap
  }
  return { lower, upper }
}

/**
 * Samples a player's Net Worth at `targetS` using linear interpolation inside snapshot bounds.
 * Active players linearly interpolate from their last snapshot to `finalNetWorth` at `durationS`
 * (preventing fake end-of-match spikes), while abandoned players carry forward flat.
 */
export function samplePlayerNetWorthAtTime(
  snapshots: MatchPlayerStatSnapshot[] | undefined,
  targetS: number,
  finalNetWorth: number,
  durationS: number,
  isAbandoned = false,
): number {
  if (targetS >= durationS - 1)
    return Math.round(finalNetWorth)
  if (!snapshots || snapshots.length === 0) {
    return durationS > 0
      ? Math.round((finalNetWorth * targetS) / durationS)
      : 0
  }

  const { lower, upper } = findBracketingSnapshots(snapshots, targetS)
  if (lower && upper) {
    if (lower.timeStampS === upper.timeStampS)
      return Math.round(lower.netWorth)
    const t = (targetS - lower.timeStampS) / (upper.timeStampS - lower.timeStampS)
    return Math.round(lower.netWorth + (upper.netWorth - lower.netWorth) * t)
  }
  if (lower) {
    if (!isAbandoned && durationS > lower.timeStampS && finalNetWorth >= lower.netWorth) {
      const t = (targetS - lower.timeStampS) / (durationS - lower.timeStampS)
      return Math.round(lower.netWorth + (finalNetWorth - lower.netWorth) * t)
    }
    return Math.round(lower.netWorth)
  }
  if (upper) {
    return upper.timeStampS > 0
      ? Math.round((upper.netWorth * targetS) / upper.timeStampS)
      : Math.round(upper.netWorth)
  }
  return 0
}

export function buildMatchTimeline(match: NormalizedMatch): MatchTimelinePoint[] {
  const durationS = Math.max(60, match.durationS)
  const points: MatchTimelinePoint[] = []
  const maxMin = Math.floor(durationS / 60)

  const sampleTimes: number[] = []
  for (let m = 0; m <= maxMin; m++)
    sampleTimes.push(m * 60)
  if (durationS - maxMin * 60 >= 15) {
    const finalMinute = Math.round(durationS / 60)
    // Avoid duplicate minute label when durationS % 60 is 15..29s
    if (finalMinute === maxMin && sampleTimes.length > 0)
      sampleTimes[sampleTimes.length - 1] = durationS
    else
      sampleTimes.push(durationS)
  }

  for (const timeS of sampleTimes) {
    let team0NetWorth = 0
    let team1NetWorth = 0
    for (const p of match.players) {
      const isAbandoned = typeof p.abandonMatchTimeS === 'number' && p.abandonMatchTimeS > 0 && p.abandonMatchTimeS < durationS - 60
      const nw = samplePlayerNetWorthAtTime(p.statSnapshots, timeS, p.netWorth, durationS, isAbandoned)
      if (p.team === 0)
        team0NetWorth += nw
      else
        team1NetWorth += nw
    }
    points.push({
      minute: Math.round(timeS / 60),
      timeS,
      team0NetWorth,
      team1NetWorth,
      netWorthDiff: team0NetWorth - team1NetWorth,
    })
  }
  return points
}

export function buildTimelineEvents(match: NormalizedMatch, isBrawlMode: boolean): MatchTimelineEvent[] {
  if (isBrawlMode)
    return []

  const events: MatchTimelineEvent[] = []
  for (const obj of match.objectives ?? []) {
    if (obj.destroyedTimeS <= 0)
      continue
    const attacker: 0 | 1 = obj.team === 0
      ? 1
      : 0
    if (obj.kind === 'walker') {
      events.push({
        timeS: obj.destroyedTimeS,
        minute: Math.round(obj.destroyedTimeS / 60),
        team: attacker,
        kind: 'walker',
        label: `Walker (${formatTeamLabel(attacker)})`,
      })
    }
    else if (obj.kind === 'shrine') {
      events.push({
        timeS: obj.destroyedTimeS,
        minute: Math.round(obj.destroyedTimeS / 60),
        team: attacker,
        kind: 'shrine',
        label: `Shrine (${formatTeamLabel(attacker)})`,
      })
    }
  }

  for (const mb of match.midBoss ?? []) {
    const isSteal = mb.teamClaimed !== null && mb.teamClaimed !== mb.teamKilled
    const beneficiary = mb.teamClaimed ?? mb.teamKilled
    events.push({
      timeS: mb.destroyedTimeS,
      minute: Math.round(mb.destroyedTimeS / 60),
      team: beneficiary,
      kind: isSteal ? 'rejuvenator_steal' : 'mid_boss',
      label: isSteal
        ? `Кража Rejuvenator (${formatTeamLabel(beneficiary)})`
        : `Mid-Boss (${formatTeamLabel(beneficiary)})`,
    })
  }

  return events.sort((a, b) => a.timeS - b.timeS)
}

function scanTimelinePeaks(timeline: MatchTimelinePoint[]): {
  peakLeadTeam0: number
  peakLeadTeam1: number
  peakLeadShareTeam0: number
  peakLeadShareTeam1: number
  leadAt9m: number
  maxAbsBefore20m: number
} {
  let peakLeadTeam0 = 0
  let peakLeadTeam1 = 0
  let peakLeadShareTeam0 = 0
  let peakLeadShareTeam1 = 0
  let leadAt9m = 0
  let maxAbsBefore20m = 0

  for (const pt of timeline) {
    const totalAtPt = Math.max(60000, pt.team0NetWorth + pt.team1NetWorth)
    if (pt.netWorthDiff > peakLeadTeam0) {
      peakLeadTeam0 = pt.netWorthDiff
      peakLeadShareTeam0 = pt.netWorthDiff / totalAtPt
    }
    if (-pt.netWorthDiff > peakLeadTeam1) {
      peakLeadTeam1 = -pt.netWorthDiff
      peakLeadShareTeam1 = -pt.netWorthDiff / totalAtPt
    }
    if (pt.timeS <= LANE_PHASE_CUTOFF_S + 30)
      leadAt9m = pt.netWorthDiff
    if (pt.timeS <= MID_PHASE_CUTOFF_S)
      maxAbsBefore20m = Math.max(maxAbsBefore20m, Math.abs(pt.netWorthDiff))
  }
  return {
    peakLeadTeam0,
    peakLeadTeam1,
    peakLeadShareTeam0,
    peakLeadShareTeam1,
    leadAt9m,
    maxAbsBefore20m,
  }
}

function classifyMatchScenario(
  timeline: MatchTimelinePoint[],
  winningTeam: 0 | 1,
): {
  scenario: MatchScenarioKind
  scenarioLabel: string
  scenarioDetail: string
  peakLeadTeam0: number
  peakLeadTeam1: number
} {
  const {
    peakLeadTeam0,
    peakLeadTeam1,
    peakLeadShareTeam0,
    peakLeadShareTeam1,
    leadAt9m,
    maxAbsBefore20m,
  } = scanTimelinePeaks(timeline)
  const losingTeam: 0 | 1 = winningTeam === 0
    ? 1
    : 0
  const losingPeak = losingTeam === 0
    ? peakLeadTeam0
    : peakLeadTeam1
  const losingPeakShare = losingTeam === 0
    ? peakLeadShareTeam0
    : peakLeadShareTeam1
  const winnerSign = winningTeam === 0
    ? 1
    : -1
  const winnerLeadAt9m = leadAt9m * winnerSign

  // Require both meaningful absolute lead (>= 5k) AND >= 4.5% of total match NW at that timestamp (or >= 12k raw)
  if ((losingPeak >= 5000 && losingPeakShare >= 0.045) || losingPeak >= 12000) {
    return {
      scenario: 'comeback',
      scenarioLabel: 'Камбэк / упущенное преимущество',
      scenarioDetail: `${formatTeamLabel(losingTeam)} вела до +${losingPeak.toLocaleString('ru-RU')} душ, но упустила контроль карты.`,
      peakLeadTeam0,
      peakLeadTeam1,
    }
  }
  if (maxAbsBefore20m <= 5000 && (timeline.at(-1)?.timeS ?? 0) >= MID_PHASE_CUTOFF_S) {
    return {
      scenario: 'close_late',
      scenarioLabel: 'Равная игра до лейта',
      scenarioDetail: 'Разрыв держался в пределах 5 000 душ до 20-й минуты - исход решили поздние тимфайты и объекты.',
      peakLeadTeam0,
      peakLeadTeam1,
    }
  }
  if (winnerLeadAt9m >= 2200) {
    return {
      scenario: 'snowball',
      scenarioLabel: 'Сноуболл с ранней игры',
      scenarioDetail: `${formatTeamLabel(winningTeam)} захватила темп уже к 9:00 (+${Math.round(winnerLeadAt9m).toLocaleString('ru-RU')} душ) и довела преимущество до победы.`,
      peakLeadTeam0,
      peakLeadTeam1,
    }
  }
  return {
    scenario: 'close_late',
    scenarioLabel: 'Постепенный перехват темпа',
    scenarioDetail: `${formatTeamLabel(winningTeam)} нарастила перевес в мидгейме и закрепила его за счет макро-контроля.`,
    peakLeadTeam0,
    peakLeadTeam1,
  }
}

function scoreSwingCandidate(
  start: MatchTimelinePoint,
  end: MatchTimelinePoint,
  winnerSign: number,
  startTotal: number,
  leadDamping: number,
): { swing: number, score: number } {
  const swing = (end.netWorthDiff - start.netWorthDiff) * winnerSign
  if (swing <= 0)
    return { swing: 0, score: 0 }
  const endTotal = Math.max(15000, end.team0NetWorth + end.team1NetWorth)
  const relSwing = swing / Math.sqrt(startTotal * endTotal)
  return { swing, score: relSwing * leadDamping * Math.sqrt(swing) }
}

function findBestSwingWindow(
  timeline: MatchTimelinePoint[],
  winnerSign: number,
): { bestSwing: number, bestStart: MatchTimelinePoint | null, bestEnd: MatchTimelinePoint | null } {
  let bestScore = 0
  let bestSwing = 0
  let bestStart: MatchTimelinePoint | null = null
  let bestEnd: MatchTimelinePoint | null = null

  for (let i = 0; i < timeline.length; i++) {
    const start = timeline[i]!
    const startTotal = Math.max(15000, start.team0NetWorth + start.team1NetWorth)
    const startWinnerShare = (start.netWorthDiff * winnerSign) / startTotal
    // Lead-size damping: swings after winner already leads by >15-20% total NW are late garbage time
    const leadDamping = startWinnerShare > 0.08
      ? Math.exp(-Math.max(0, startWinnerShare - 0.08) * 6.5)
      : 1.0

    for (let j = i + 1; j < timeline.length; j++) {
      const end = timeline[j]!
      const dt = end.timeS - start.timeS
      if (dt < 90)
        continue
      if (dt > 300)
        break
      const { swing, score } = scoreSwingCandidate(start, end, winnerSign, startTotal, leadDamping)
      if (score > bestScore) {
        bestScore = score
        bestSwing = swing
        bestStart = start
        bestEnd = end
      }
    }
  }
  return { bestSwing, bestStart, bestEnd }
}

function countTeamDeathsInWindow(
  players: MatchPlayer[],
  team: 0 | 1,
  startTimeS: number,
  endTimeS: number,
): number {
  let count = 0
  for (const p of players) {
    if (p.team !== team)
      continue
    for (const d of p.deathDetails ?? []) {
      if (d.gameTimeS >= startTimeS && d.gameTimeS <= endTimeS)
        count += 1
    }
  }
  return count
}

function findTurningPoint(
  match: NormalizedMatch,
  timeline: MatchTimelinePoint[],
  events: MatchTimelineEvent[],
): MatchTurningPoint | null {
  if (timeline.length < 3)
    return null

  const winnerSign = match.winningTeam === 0
    ? 1
    : -1
  const { bestSwing, bestStart, bestEnd } = findBestSwingWindow(timeline, winnerSign)
  if (!bestStart || !bestEnd || bestSwing < 1500)
    return null

  const windowEvents = events
    .filter(e => e.timeS >= bestStart.timeS - 15 && e.timeS <= bestEnd.timeS + 15)
    .map(e => `${e.label} (${e.minute}м)`)

  const losingTeam: 0 | 1 = match.winningTeam === 0
    ? 1
    : 0
  const losingDeathsInWindow = countTeamDeathsInWindow(match.players, losingTeam, bestStart.timeS, bestEnd.timeS)
  if (losingDeathsInWindow >= 3)
    windowEvents.unshift(`${formatCountRu(losingDeathsInWindow, 'смерть', 'смерти', 'смертей')} у ${formatTeamLabel(losingTeam)}`)

  return {
    startMinute: bestStart.minute,
    endMinute: bestEnd.minute,
    startTimeS: bestStart.timeS,
    endTimeS: bestEnd.timeS,
    swingSouls: Math.round(bestSwing),
    winningTeam: match.winningTeam,
    summary: `Перелом на ${bestStart.minute}-${bestEnd.minute} мин: рывок +${Math.round(bestSwing).toLocaleString('ru-RU')} душ в пользу ${formatTeamLabel(match.winningTeam)}.`,
    events: windowEvents.slice(0, 4),
  }
}

/**
 * Integrates exact minutes each team spent holding fewer unlocked Flex Slots than the opponent.
 */
export function computeFlexSlotDeficitMinutes(match: NormalizedMatch): [number, number] {
  const durationS = Math.max(1, match.durationS)
  const team0Unlocks = (match.objectives ?? [])
    .filter(o => o.team === 1 && o.kind === 'walker' && o.destroyedTimeS > 0)
    .map(o => o.destroyedTimeS)
    .sort((a, b) => a - b)
    .slice(0, 3)
  const team1Unlocks = (match.objectives ?? [])
    .filter(o => o.team === 0 && o.kind === 'walker' && o.destroyedTimeS > 0)
    .map(o => o.destroyedTimeS)
    .sort((a, b) => a - b)
    .slice(0, 3)

  const checkpoints = Array.from(new Set([
    0,
    ...team0Unlocks,
    ...team1Unlocks,
    durationS,
  ]))
    .filter(t => t >= 0 && t <= durationS)
    .sort((a, b) => a - b)

  let deficit0S = 0
  let deficit1S = 0
  for (let i = 0; i < checkpoints.length - 1; i++) {
    const start = checkpoints[i]!
    const end = checkpoints[i + 1]!
    const dt = end - start
    if (dt <= 0)
      continue
    const slots0 = 9 + team0Unlocks.filter(t => t <= start).length
    const slots1 = 9 + team1Unlocks.filter(t => t <= start).length
    if (slots0 < slots1)
      deficit0S += dt
    else if (slots1 < slots0)
      deficit1S += dt
  }

  return [
    Number((deficit0S / 60).toFixed(1)),
    Number((deficit1S / 60).toFixed(1)),
  ]
}

function sumLanePlayersAt9m(players: MatchPlayer[]): { netWorth: number, sampledCount: number, earlyDeaths: number } {
  let netWorth = 0
  let sampledCount = 0
  let earlyDeaths = 0
  for (const p of players) {
    const snap = interpolateSnapshotAtTime(p.statSnapshots, LANE_PHASE_CUTOFF_S)
    if (snap) {
      netWorth += Math.round(snap.netWorth)
      sampledCount += 1
    }
    earlyDeaths += (p.deathDetails ?? []).filter(d => d.gameTimeS <= LANE_PHASE_CUTOFF_S).length
  }
  return { netWorth, sampledCount, earlyDeaths }
}

function buildSingleLaneSummary(
  match: NormalizedMatch,
  catalog: DeadlockCatalog,
  laneIndex: number,
  group: { team0: MatchPlayer[], team1: MatchPlayer[] },
): MatchLaneSummary {
  const s0 = sumLanePlayersAt9m(group.team0)
  const s1 = sumLanePlayersAt9m(group.team1)
  const hasComparableSamples = s0.sampledCount > 0 && s1.sampledCount > 0
  const netWorthDiffAt9m = hasComparableSamples
    ? Math.round(
        ((s0.netWorth / s0.sampledCount) - (s1.netWorth / s1.sampledCount))
        * Math.min(s0.sampledCount, s1.sampledCount),
      )
    : 0
  const { outcome, eventTimeS } = resolveGuardianOutcome(match, 0, laneIndex)
  const guardianWinner: 0 | 1 | null = outcome === 'destroyed_first'
    ? 0
    : outcome === 'lost_first'
      ? 1
      : null

  const guardianBonus = guardianWinner === 0
    ? 400
    : guardianWinner === 1
      ? -400
      : 0
  const effectiveDiff = netWorthDiffAt9m + guardianBonus
  const winner: 0 | 1 | null = hasComparableSamples && effectiveDiff >= 900
    ? 0
    : hasComparableSamples && effectiveDiff <= -900
      ? 1
      : null

  const mapHero = (p: MatchPlayer) => {
    const hero = catalog.heroes[p.heroId]
    return {
      accountId: p.accountId,
      heroName: hero?.name ?? p.personaName,
      heroImage: hero?.smallImage || hero?.cardImage || '',
    }
  }

  return {
    laneIndex,
    laneName: catalog.lanes?.[laneIndex]?.name ?? `Линия #${laneIndex}`,
    team0Heroes: group.team0.map(mapHero),
    team1Heroes: group.team1.map(mapHero),
    team0NetWorthAt9m: s0.netWorth,
    team1NetWorthAt9m: s1.netWorth,
    netWorthDiffAt9m,
    team0EarlyDeaths: s0.earlyDeaths,
    team1EarlyDeaths: s1.earlyDeaths,
    guardianWinner,
    guardianTimeS: eventTimeS,
    winner,
  }
}

function buildLaneSummaries(
  match: NormalizedMatch,
  catalog: DeadlockCatalog,
  isBrawlMode: boolean,
  effectiveLaneByAccount: Map<number, number>,
): MatchLaneSummary[] {
  if (isBrawlMode || match.durationS < LANE_PHASE_CUTOFF_S)
    return []

  const byLane = new Map<number, { team0: MatchPlayer[], team1: MatchPlayer[] }>()
  for (const p of match.players) {
    const laneIdx = effectiveLaneByAccount.get(p.accountId) ?? p.assignedLane
    if (laneIdx <= 0)
      continue
    const group = byLane.get(laneIdx) ?? { team0: [], team1: [] }
    if (p.team === 0)
      group.team0.push(p)
    else
      group.team1.push(p)
    byLane.set(laneIdx, group)
  }

  const summaries: MatchLaneSummary[] = []
  const sortedLanes = [
    ...byLane.keys(),
  ].sort((a, b) => a - b)
  for (const laneIndex of sortedLanes) {
    const group = byLane.get(laneIndex)!
    if (group.team0.length > 0 || group.team1.length > 0)
      summaries.push(buildSingleLaneSummary(match, catalog, laneIndex, group))
  }

  return summaries
}

function buildGoldSourcesComparison(match: NormalizedMatch, isBrawlMode: boolean): TeamGoldSourceRow[] {
  const accum = () => ({
    lane: 0,
    neutrals: 0,
    kills: 0,
    objectives: 0,
    breakables: 0,
    deathLoss: 0,
    denies: 0,
    buffs: 0,
  })
  const t0 = accum()
  const t1 = accum()

  for (const p of match.players) {
    const target = p.team === 0
      ? t0
      : t1
    const src = extractPlayerGoldSources(p.statSnapshots?.at(-1))
    target.lane += src.laneCreeps
    target.neutrals += src.neutrals
    target.kills += src.killsAndAssists
    target.objectives += src.objectives
    target.breakables += src.breakablesAndUrn
    target.deathLoss += src.deathLoss
    target.denies += p.denies
    target.buffs += (p.buffs ?? []).filter(b => b.isPermanent).reduce((s, b) => s + b.count, 0)
  }

  const rows: TeamGoldSourceRow[] = [
    {
      key: 'lane',
      label: 'Волны крипов и орбы',
      team0Value: t0.lane,
      team1Value: t1.lane,
      diff: t0.lane - t1.lane,
      unit: 'souls',
    },
    {
      key: 'neutrals',
      label: 'Нейтральные лагеря',
      team0Value: t0.neutrals,
      team1Value: t1.neutrals,
      diff: t0.neutrals - t1.neutrals,
      unit: 'souls',
    },
    {
      key: 'kills',
      label: 'Киллы и ассисты',
      team0Value: t0.kills,
      team1Value: t1.kills,
      diff: t0.kills - t1.kills,
      unit: 'souls',
    },
    {
      key: 'objectives',
      label: 'Объективы',
      team0Value: t0.objectives,
      team1Value: t1.objectives,
      diff: t0.objectives - t1.objectives,
      unit: 'souls',
    },
    {
      key: 'breakables',
      label: 'Ящики и урна',
      team0Value: t0.breakables,
      team1Value: t1.breakables,
      diff: t0.breakables - t1.breakables,
      unit: 'souls',
    },
    {
      key: 'deathLoss',
      label: 'Потери душ на смертях',
      team0Value: t0.deathLoss,
      team1Value: t1.deathLoss,
      diff: t1.deathLoss - t0.deathLoss,
      unit: 'souls',
    },
    {
      key: 'denies',
      label: 'Денаи орбов',
      team0Value: t0.denies,
      team1Value: t1.denies,
      diff: t0.denies - t1.denies,
      unit: 'count',
    },
  ]
  if (!isBrawlMode) {
    rows.push({
      key: 'buffs',
      label: 'Баффы со статуй',
      team0Value: t0.buffs,
      team1Value: t1.buffs,
      diff: t0.buffs - t1.buffs,
      unit: 'count',
    })
  }
  return rows.filter(r => r.team0Value > 0 || r.team1Value > 0)
}

function projectDeathPosNorm(
  pos: { x: number, y: number } | null | undefined,
  mapRadius: number,
): { xNorm: number, yNorm: number } | null {
  if (!pos)
    return null
  const rawX = (pos.x + mapRadius) / (2 * mapRadius)
  const rawY = 1 - (pos.y + mapRadius) / (2 * mapRadius)
  const dx = rawX - 0.5
  const dy = rawY - 0.5
  const dist = Math.hypot(dx, dy)
  const scale = dist > 0.455 && dist > 0
    ? 0.455 / dist
    : 1
  return { xNorm: 0.5 + dx * scale, yNorm: 0.5 + dy * scale }
}

function accumulatePlayerIntoTeam(
  t: TeamOverviewTotals,
  p: MatchPlayer,
  match: NormalizedMatch,
  hardCcBySlot: Map<number, number>,
  isBrawlMode: boolean,
  mapRadius: number,
): void {
  t.kills += p.kills
  t.deaths += p.deaths
  t.assists += p.assists
  t.netWorth += p.netWorth
  t.playerDamage += Math.round(p.totals.playerDamage)
  t.bossDamage += Math.round(p.totals.bossDamage ?? 0)
  t.playerHealing += Math.round(p.totals.playerHealing)
  t.teammateHealing += Math.round(p.totals.teammateHealing)
  t.healPrevented += Math.round(p.totals.healPrevented)
  t.hardCcSeconds = Number((t.hardCcSeconds + (hardCcBySlot.get(p.playerSlot) ?? 0)).toFixed(1))
  t.permanentBuffs += (p.buffs ?? []).filter(b => b.isPermanent).reduce((s, b) => s + b.count, 0)

  for (const d of p.deathDetails ?? []) {
    const effectiveDeadS = Math.min(
      Math.max(0, d.deathDurationS),
      Math.max(0, match.durationS - d.gameTimeS),
    )
    t.totalDeadTimeS += Math.round(effectiveDeadS)
    if (d.gameTimeS > MID_PHASE_CUTOFF_S)
      t.lateDeaths += 1
    if (!isBrawlMode && overlapsEnemyMidBossKill(d.gameTimeS, d.deathDurationS, match, p.team, projectDeathPosNorm(d.deathPos, mapRadius)))
      t.deathsBeforeEnemyMidBoss += 1
  }
}

function accumulateMatchObjectivesIntoTeams(
  totals: [TeamOverviewTotals, TeamOverviewTotals],
  match: NormalizedMatch,
): void {
  for (const obj of match.objectives ?? []) {
    if (obj.destroyedTimeS <= 0)
      continue
    const attacker: 0 | 1 = obj.team === 0
      ? 1
      : 0
    if (obj.kind === 'guardian')
      totals[attacker].guardiansDestroyed += 1
    else if (obj.kind === 'walker')
      totals[attacker].walkersDestroyed += 1
    else if (obj.kind === 'shrine')
      totals[attacker].shrinesDestroyed += 1
  }

  for (const mb of match.midBoss ?? []) {
    totals[mb.teamKilled].midBossKills += 1
    if (mb.teamClaimed !== null) {
      totals[mb.teamClaimed].midBossClaims += 1
      if (mb.teamClaimed !== mb.teamKilled)
        totals[mb.teamClaimed].midBossSteals += 1
    }
  }
}

function buildTeamTotals(
  match: NormalizedMatch,
  catalog: DeadlockCatalog,
  isBrawlMode: boolean,
  hardCcBySlot: Map<number, number>,
): [TeamOverviewTotals, TeamOverviewTotals] {
  const rawRadius = catalog.map?.radius
  const mapRadius = typeof rawRadius === 'number' && rawRadius > 0
    ? rawRadius
    : DEFAULT_MAP_RADIUS
  const flexDeficit: [number, number] = isBrawlMode
    ? [0, 0]
    : computeFlexSlotDeficitMinutes(match)

  const createEmpty = (team: 0 | 1): TeamOverviewTotals => ({
    team,
    kills: 0,
    deaths: 0,
    assists: 0,
    netWorth: 0,
    playerDamage: 0,
    bossDamage: 0,
    playerHealing: 0,
    teammateHealing: 0,
    healPrevented: 0,
    hardCcSeconds: 0,
    totalDeadTimeS: 0,
    lateDeaths: 0,
    guardiansDestroyed: 0,
    walkersDestroyed: 0,
    shrinesDestroyed: 0,
    unlockedFlexSlots: match.unlockedSlotsByTeam?.[team] ?? 9,
    flexSlotDeficitMin: flexDeficit[team],
    midBossKills: 0,
    midBossClaims: 0,
    midBossSteals: 0,
    deathsBeforeEnemyMidBoss: 0,
    permanentBuffs: 0,
  })

  const totals: [TeamOverviewTotals, TeamOverviewTotals] = [
    createEmpty(0),
    createEmpty(1),
  ]

  for (const p of match.players)
    accumulatePlayerIntoTeam(totals[p.team], p, match, hardCcBySlot, isBrawlMode, mapRadius)

  accumulateMatchObjectivesIntoTeams(totals, match)
  return totals
}

function addObjectiveAndMidBossCauses(params: {
  causes: MatchRootCause[]
  team: 0 | 1
  own: TeamOverviewTotals
  enemy: TeamOverviewTotals
  isBrawlMode: boolean
}): void {
  const { causes, own, enemy, isBrawlMode } = params
  if (isBrawlMode)
    return

  if (own.flexSlotDeficitMin >= 4 || enemy.walkersDestroyed - own.walkersDestroyed >= 1) {
    const walkerGap = enemy.walkersDestroyed - own.walkersDestroyed
    const bossGap = enemy.bossDamage - own.bossDamage
    const impact = own.flexSlotDeficitMin * 4 + Math.max(0, walkerGap) * 18 + (bossGap > 15000
      ? 14
      : 0)
    causes.push({
      id: 'objectives-flex',
      category: 'objectives',
      severity: own.flexSlotDeficitMin >= 8 || walkerGap >= 2
        ? 'high'
        : 'medium',
      title: 'Дефицит Flex-слотов и давление на объекты',
      metricLabel: own.flexSlotDeficitMin >= 1
        ? `${own.flexSlotDeficitMin} мин меньше слотов`
        : `${own.walkersDestroyed}:${enemy.walkersDestroyed} по Walker`,
      detail: `Слоты: ${own.unlockedFlexSlots} против ${enemy.unlockedFlexSlots} (${own.flexSlotDeficitMin} мин в отставании). Урон по объектам: ${own.bossDamage.toLocaleString('ru-RU')} против ${enemy.bossDamage.toLocaleString('ru-RU')}.`,
      impactScore: Math.round(impact),
    })
  }

  const mbClaimGap = enemy.midBossClaims - own.midBossClaims
  if (mbClaimGap > 0 || enemy.midBossSteals > 0 || own.deathsBeforeEnemyMidBoss >= 2) {
    const impact = Math.max(0, mbClaimGap) * 28 + enemy.midBossSteals * 32 + own.deathsBeforeEnemyMidBoss * 10
    const stealPart = enemy.midBossSteals > 0
      ? `, украдено Rejuvenator: ${enemy.midBossSteals}`
      : ''
    const deathPart = own.deathsBeforeEnemyMidBoss > 0
      ? `; ${formatCountRu(own.deathsBeforeEnemyMidBoss, 'смерть', 'смерти', 'смертей')} в окне вражеского Mid-Boss`
      : ''
    causes.push({
      id: 'mid-boss',
      category: 'mid_boss',
      severity: enemy.midBossSteals > 0 || mbClaimGap >= 2
        ? 'high'
        : 'medium',
      title: 'Потеря контроля Mid-Boss и Rejuvenator',
      metricLabel: `${own.midBossClaims}:${enemy.midBossClaims} Rejuvenator`,
      detail: `Клеймы Rejuvenator: ${own.midBossClaims} против ${enemy.midBossClaims}${stealPart}${deathPart}.`,
      impactScore: Math.round(impact),
    })
  }
}

function addLaningAndEconomyCauses(params: {
  causes: MatchRootCause[]
  team: 0 | 1
  lanes: MatchLaneSummary[]
  goldSources: TeamGoldSourceRow[]
  own: TeamOverviewTotals
  enemy: TeamOverviewTotals
}): void {
  const { causes, team, lanes, goldSources, own, enemy } = params
  const sign = team === 0
    ? 1
    : -1

  if (lanes.length > 0) {
    const lostLanes = lanes.filter(l => l.winner !== null && l.winner !== team)
    const totalLaneDiff = lanes.reduce((sum, l) => sum + l.netWorthDiffAt9m * sign, 0)
    if (lostLanes.length >= 2 || totalLaneDiff <= -2500) {
      const worstLane = [...lanes].sort((a, b) => (a.netWorthDiffAt9m * sign) - (b.netWorthDiffAt9m * sign))[0]!
      const worstDiff = Math.round(worstLane.netWorthDiffAt9m * sign)
      causes.push({
        id: 'laning-deficit',
        category: 'laning',
        severity: lostLanes.length >= 2 && totalLaneDiff <= -3500
          ? 'high'
          : 'medium',
        title: 'Проигранная стадия линий (0-9 мин)',
        metricLabel: `${totalLaneDiff >= 0
          ? '+'
          : ''}${Math.round(totalLaneDiff).toLocaleString('ru-RU')} душ к 9:00`,
        detail: `Проиграно линий: ${lostLanes.length} из ${lanes.length}. Самая тяжелая - ${worstLane.laneName} (${worstDiff.toLocaleString('ru-RU')} душ к 9:00).`,
        impactScore: Math.round(Math.abs(Math.min(0, totalLaneDiff)) / 100 + lostLanes.length * 14),
      })
    }
  }

  const soulSources = goldSources
    .filter(r => r.unit === 'souls')
    .map(r => ({
      ...r,
      teamDelta: r.diff * sign,
    }))
    .filter(r => r.teamDelta <= -2500)
    .sort((a, b) => a.teamDelta - b.teamDelta)

  // Prefer actionable macro farm sources (lanes/neutrals/objectives/breakables) over kill bounty symptom
  const macroLeaks = soulSources.filter(r => r.key !== 'kills')
  const biggestLeak = macroLeaks[0] ?? soulSources[0]
  const totalNwGap = enemy.netWorth - own.netWorth
  if (biggestLeak && totalNwGap >= 3000) {
    causes.push({
      id: `economy-leak-${biggestLeak.key}`,
      category: 'economy',
      severity: Math.abs(biggestLeak.teamDelta) >= 7000
        ? 'high'
        : 'medium',
      title: `Утечка экономики: ${biggestLeak.label.toLowerCase()}`,
      metricLabel: `${biggestLeak.teamDelta.toLocaleString('ru-RU')} душ`,
      detail: `Крупнейший разрыв по источникам душ - "${biggestLeak.label}" (${Math.abs(biggestLeak.teamDelta).toLocaleString('ru-RU')} душ отставания при общей разнице ${totalNwGap.toLocaleString('ru-RU')}).`,
      impactScore: Math.round(Math.abs(biggestLeak.teamDelta) / 140),
    })
  }
}

function addCombatAndTavernCauses(params: {
  causes: MatchRootCause[]
  own: TeamOverviewTotals
  enemy: TeamOverviewTotals
  durationMin: number
}): void {
  const { causes, own, enemy, durationMin } = params
  const durScale = clamp(durationMin / 30, 0.55, 1.35)

  const deadGapS = own.totalDeadTimeS - enemy.totalDeadTimeS
  const lateDeathGap = own.lateDeaths - enemy.lateDeaths
  const deadGapWarn = Math.round(120 * durScale)
  const deadGapHigh = Math.round(240 * durScale)
  if (deadGapS >= deadGapWarn || lateDeathGap >= 4) {
    const metricLabel = deadGapS > 0
      ? `+${formatDurationShort(deadGapS)} в таверне`
      : `+${lateDeathGap} поздних смертей`
    causes.push({
      id: 'tavern-time',
      category: 'combat',
      severity: deadGapS >= deadGapHigh || lateDeathGap >= 6
        ? 'high'
        : 'medium',
      title: 'Критичное время в таверне и поздние смерти',
      metricLabel,
      detail: `Команда провела в таверне ${formatDurationShort(own.totalDeadTimeS)} против ${formatDurationShort(enemy.totalDeadTimeS)} (смертей после 20:00: ${own.lateDeaths} против ${enemy.lateDeaths}).`,
      impactScore: Math.round(Math.max(0, deadGapS) / (5 * durScale) + Math.max(0, lateDeathGap) * 6),
    })
  }

  const ccGap = enemy.hardCcSeconds - own.hardCcSeconds
  const ccGapWarn = Math.round(20 * durScale)
  const ccFloor = Math.round(35 * durScale)
  if (ccGap >= ccGapWarn && enemy.hardCcSeconds >= ccFloor) {
    causes.push({
      id: 'hard-cc-gap',
      category: 'combat',
      severity: ccGap >= Math.round(45 * durScale)
        ? 'high'
        : 'medium',
      title: 'Нехватка жесткого контроля (Hard CC)',
      metricLabel: `${own.hardCcSeconds}с vs ${enemy.hardCcSeconds}с CC`,
      detail: `Соперник выдал на ${ccGap.toFixed(0)} с больше Hard CC (Stun/Silence/Root/Tether/Sleep), удерживая инициативу в тимфайтах.`,
      impactScore: Math.round((ccGap / durScale) * 0.9),
    })
  }

  const healGap = enemy.playerHealing - own.playerHealing
  const grossEnemyHeal = enemy.playerHealing + own.healPrevented
  const antiHealRatio = grossEnemyHeal > 0
    ? own.healPrevented / grossEnemyHeal
    : 1
  if (enemy.playerHealing >= Math.round(25000 * durScale) && healGap >= Math.round(10000 * durScale) && antiHealRatio < 0.25) {
    causes.push({
      id: 'anti-heal-deficit',
      category: 'combat',
      severity: healGap >= Math.round(25000 * durScale)
        ? 'high'
        : 'medium',
      title: 'Дефицит антихила против сустейна врага',
      metricLabel: `${own.healPrevented.toLocaleString('ru-RU')} антихила`,
      detail: `Соперник восстановил ${enemy.playerHealing.toLocaleString('ru-RU')} HP (+${healGap.toLocaleString('ru-RU')} к вашему хилу), при этом заблокировано только ${own.healPrevented.toLocaleString('ru-RU')} (${Math.round(antiHealRatio * 100)}%).`,
      impactScore: Math.round(healGap / (550 * durScale)),
    })
  }
}

function addWinnerObjectivesFactor(
  causes: MatchRootCause[],
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
): void {
  const flexLeadMin = enemy.flexSlotDeficitMin
  const walkerLead = own.walkersDestroyed - enemy.walkersDestroyed
  const bossLead = own.bossDamage - enemy.bossDamage
  if (flexLeadMin < 4 && walkerLead < 1 && bossLead < 15000)
    return

  const impact = flexLeadMin * 4 + Math.max(0, walkerLead) * 18 + (bossLead >= 15000
    ? 14
    : 0)
  const metricLabel = flexLeadMin >= 1
    ? `+${flexLeadMin} мин по слотам`
    : walkerLead >= 1
      ? `${own.walkersDestroyed}:${enemy.walkersDestroyed} по Walker`
      : `+${bossLead.toLocaleString('ru-RU')} по объектам`
  const slotPart = flexLeadMin >= 1
    ? ` (${flexLeadMin} мин в преимуществе)`
    : ''
  causes.push({
    id: 'objectives-flex-win',
    category: 'objectives',
    severity: flexLeadMin >= 8 || walkerLead >= 2
      ? 'high'
      : 'medium',
    title: 'Давление на объекты и перевес по Flex-слотам',
    metricLabel,
    detail: `Слоты: ${own.unlockedFlexSlots} против ${enemy.unlockedFlexSlots}${slotPart}. Урон по объектам: ${own.bossDamage.toLocaleString('ru-RU')} против ${enemy.bossDamage.toLocaleString('ru-RU')}.`,
    impactScore: Math.round(impact),
  })
}

function addWinnerMidBossFactor(
  causes: MatchRootCause[],
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
): void {
  const mbClaimLead = own.midBossClaims - enemy.midBossClaims
  if (mbClaimLead <= 0 && own.midBossSteals <= 0 && enemy.deathsBeforeEnemyMidBoss < 2)
    return

  const impact = Math.max(0, mbClaimLead) * 28 + own.midBossSteals * 32 + enemy.deathsBeforeEnemyMidBoss * 10
  const stealPart = own.midBossSteals > 0
    ? `, украдено Rejuvenator: ${own.midBossSteals}`
    : ''
  const deathPart = enemy.deathsBeforeEnemyMidBoss > 0
    ? `; ${formatCountRu(enemy.deathsBeforeEnemyMidBoss, 'смерть', 'смерти', 'смертей')} соперника в окне Mid-Boss`
    : ''
  causes.push({
    id: 'mid-boss-win',
    category: 'mid_boss',
    severity: own.midBossSteals > 0 || mbClaimLead >= 2
      ? 'high'
      : 'medium',
    title: 'Контроль Mid-Boss и Rejuvenator',
    metricLabel: `${own.midBossClaims}:${enemy.midBossClaims} Rejuvenator`,
    detail: `Клеймы Rejuvenator: ${own.midBossClaims} против ${enemy.midBossClaims}${stealPart}${deathPart}.`,
    impactScore: Math.round(impact),
  })
}

function addWinnerObjectiveAndMidBossFactors(params: {
  causes: MatchRootCause[]
  own: TeamOverviewTotals
  enemy: TeamOverviewTotals
  isBrawlMode: boolean
}): void {
  const { causes, own, enemy, isBrawlMode } = params
  if (isBrawlMode)
    return
  addWinnerObjectivesFactor(causes, own, enemy)
  addWinnerMidBossFactor(causes, own, enemy)
}

function addWinnerLaningAndEconomyFactors(params: {
  causes: MatchRootCause[]
  team: 0 | 1
  lanes: MatchLaneSummary[]
  goldSources: TeamGoldSourceRow[]
  own: TeamOverviewTotals
  enemy: TeamOverviewTotals
}): void {
  const { causes, team, lanes, goldSources, own, enemy } = params
  const sign = team === 0
    ? 1
    : -1

  if (lanes.length > 0) {
    const wonLanes = lanes.filter(l => l.winner === team)
    const totalLaneDiff = lanes.reduce((sum, l) => sum + l.netWorthDiffAt9m * sign, 0)
    if (wonLanes.length >= 2 || totalLaneDiff >= 2500) {
      const bestLane = [...lanes].sort((a, b) => (b.netWorthDiffAt9m * sign) - (a.netWorthDiffAt9m * sign))[0]!
      const bestDiff = Math.round(bestLane.netWorthDiffAt9m * sign)
      causes.push({
        id: 'laning-advantage',
        category: 'laning',
        severity: wonLanes.length >= 2 && totalLaneDiff >= 3500
          ? 'high'
          : 'medium',
        title: 'Выигранная стадия линий (0-9 мин)',
        metricLabel: `+${Math.round(Math.max(0, totalLaneDiff)).toLocaleString('ru-RU')} душ к 9:00`,
        detail: `Выиграно линий: ${wonLanes.length} из ${lanes.length}. Сильнейшая - ${bestLane.laneName} (${bestDiff >= 0
          ? '+'
          : ''}${bestDiff.toLocaleString('ru-RU')} душ к 9:00).`,
        impactScore: Math.round(Math.max(0, totalLaneDiff) / 100 + wonLanes.length * 14),
      })
    }
  }

  const soulSources = goldSources
    .filter(r => r.unit === 'souls')
    .map(r => ({
      ...r,
      teamDelta: r.diff * sign,
    }))
    .filter(r => r.teamDelta >= 2500)
    .sort((a, b) => b.teamDelta - a.teamDelta)

  // Mirror loser branch: prioritize macro farm sources over kill bounty symptom
  const macroGains = soulSources.filter(r => r.key !== 'kills')
  const biggestGain = macroGains[0] ?? soulSources[0]
  const totalNwLead = own.netWorth - enemy.netWorth
  if (biggestGain && totalNwLead >= 3000) {
    causes.push({
      id: `economy-lead-${biggestGain.key}`,
      category: 'economy',
      severity: biggestGain.teamDelta >= 7000
        ? 'high'
        : 'medium',
      title: `Преимущество в экономике: ${biggestGain.label.toLowerCase()}`,
      metricLabel: `+${biggestGain.teamDelta.toLocaleString('ru-RU')} душ`,
      detail: `Крупнейший перевес по источникам душ - "${biggestGain.label}" (+${biggestGain.teamDelta.toLocaleString('ru-RU')} душ при общем перевесе +${totalNwLead.toLocaleString('ru-RU')}).`,
      impactScore: Math.round(biggestGain.teamDelta / 140),
    })
  }
}

function addWinnerCombatAndTavernFactors(params: {
  causes: MatchRootCause[]
  own: TeamOverviewTotals
  enemy: TeamOverviewTotals
  durationMin: number
}): void {
  const { causes, own, enemy, durationMin } = params
  const durScale = clamp(durationMin / 30, 0.55, 1.35)

  const deadLeadS = enemy.totalDeadTimeS - own.totalDeadTimeS
  const lateDeathLead = enemy.lateDeaths - own.lateDeaths
  const deadLeadWarn = Math.round(120 * durScale)
  const deadLeadHigh = Math.round(240 * durScale)
  if (deadLeadS >= deadLeadWarn || lateDeathLead >= 4) {
    const metricLabel = deadLeadS > 0
      ? `-${formatDurationShort(deadLeadS)} в таверне`
      : `-${lateDeathLead} поздних смертей`
    causes.push({
      id: 'tavern-time-win',
      category: 'combat',
      severity: deadLeadS >= deadLeadHigh || lateDeathLead >= 6
        ? 'high'
        : 'medium',
      title: 'Выше выживаемость и дисциплина в лейте',
      metricLabel,
      detail: `Команда провела в таверне ${formatDurationShort(own.totalDeadTimeS)} против ${formatDurationShort(enemy.totalDeadTimeS)} (смертей после 20:00: ${own.lateDeaths} против ${enemy.lateDeaths}).`,
      impactScore: Math.round(Math.max(0, deadLeadS) / (5 * durScale) + Math.max(0, lateDeathLead) * 6),
    })
  }

  const ccLead = own.hardCcSeconds - enemy.hardCcSeconds
  const ccLeadWarn = Math.round(20 * durScale)
  const ccFloor = Math.round(35 * durScale)
  if (ccLead >= ccLeadWarn && own.hardCcSeconds >= ccFloor) {
    causes.push({
      id: 'hard-cc-lead',
      category: 'combat',
      severity: ccLead >= Math.round(45 * durScale)
        ? 'high'
        : 'medium',
      title: 'Преимущество по жесткому контролю (Hard CC)',
      metricLabel: `${own.hardCcSeconds}с vs ${enemy.hardCcSeconds}с CC`,
      detail: `Команда выдала на ${ccLead.toFixed(0)} с больше Hard CC (Stun/Silence/Root/Tether/Sleep), диктуя темп тимфайтов.`,
      impactScore: Math.round((ccLead / durScale) * 0.9),
    })
  }

  const healLead = own.playerHealing - enemy.playerHealing
  const grossOwnHeal = own.playerHealing + enemy.healPrevented
  const enemyAntiHealRatio = grossOwnHeal > 0
    ? enemy.healPrevented / grossOwnHeal
    : 1
  if (own.playerHealing >= Math.round(25000 * durScale) && healLead >= Math.round(10000 * durScale) && enemyAntiHealRatio < 0.25) {
    causes.push({
      id: 'sustain-advantage',
      category: 'combat',
      severity: healLead >= Math.round(25000 * durScale)
        ? 'high'
        : 'medium',
      title: 'Перевес по сустейну и лечению в файтах',
      metricLabel: `+${healLead.toLocaleString('ru-RU')} HP хила`,
      detail: `Команда восстановила ${own.playerHealing.toLocaleString('ru-RU')} HP (+${healLead.toLocaleString('ru-RU')} к хилу врага), а соперник заблокировал лишь ${enemy.healPrevented.toLocaleString('ru-RU')} (${Math.round(enemyAntiHealRatio * 100)}%).`,
      impactScore: Math.round(healLead / (550 * durScale)),
    })
  }
}

function buildFallbackCause(
  team: 0 | 1,
  winningTeam: 0 | 1,
  own: TeamOverviewTotals,
  enemy: TeamOverviewTotals,
): MatchRootCause {
  if (team === winningTeam) {
    const dmgLead = own.playerDamage - enemy.playerDamage
    return {
      id: 'overall-balance',
      category: 'combat',
      severity: 'low',
      title: 'Уверенный контроль по всем макро-осям',
      metricLabel: `${own.kills}/${own.deaths} K/D`,
      detail: dmgLead > 0
        ? `Команда обошла соперника по командному урону на ${dmgLead.toLocaleString('ru-RU')} и точнее реализовала ключевые драки.`
        : 'Основные показатели были близки - победу принесли дисциплина позиционирования и фокус целей в решающих файтах.',
      impactScore: 10,
    }
  }
  const dmgGap = enemy.playerDamage - own.playerDamage
  return {
    id: 'overall-balance',
    category: 'combat',
    severity: 'low',
    title: 'Матч без критического провала по одной оси',
    metricLabel: `${own.kills}/${own.deaths} K/D`,
    detail: dmgGap > 0
      ? `Соперник обошел по командному урону на ${dmgGap.toLocaleString('ru-RU')} и точнее реализовал ключевые драки.`
      : 'Основные показатели были близки - исход решили тайминги позиционирования и фокус целей.',
    impactScore: 10,
  }
}

function buildRootCausesForTeam(params: {
  team: 0 | 1
  teams: [TeamOverviewTotals, TeamOverviewTotals]
  lanes: MatchLaneSummary[]
  goldSources: TeamGoldSourceRow[]
  turningPoint: MatchTurningPoint | null
  winningTeam: 0 | 1
  isBrawlMode: boolean
  durationMin: number
}): MatchRootCause[] {
  const { team, teams, lanes, goldSources, turningPoint, winningTeam, isBrawlMode, durationMin } = params
  const own = teams[team]
  const enemy = teams[team === 0
    ? 1
    : 0]
  const isWinner = team === winningTeam
  const causes: MatchRootCause[] = []

  if (turningPoint) {
    causes.push({
      id: isWinner
        ? 'turning-point-win'
        : 'turning-point',
      category: 'turning_point',
      severity: turningPoint.swingSouls >= 6000
        ? 'high'
        : 'medium',
      title: `Переломное окно (${turningPoint.startMinute}-${turningPoint.endMinute} мин)`,
      metricLabel: `${isWinner
        ? '+'
        : '-'}${turningPoint.swingSouls.toLocaleString('ru-RU')} душ`,
      detail: turningPoint.events.length > 0
        ? `${turningPoint.summary} Ключевые события: ${turningPoint.events.join(', ')}.`
        : turningPoint.summary,
      impactScore: Math.min(72, Math.round(turningPoint.swingSouls / 110)),
    })
  }

  if (isWinner) {
    addWinnerObjectiveAndMidBossFactors({ causes, own, enemy, isBrawlMode })
    addWinnerLaningAndEconomyFactors({
      causes,
      team,
      lanes,
      goldSources,
      own,
      enemy,
    })
    addWinnerCombatAndTavernFactors({ causes, own, enemy, durationMin })
  }
  else {
    addObjectiveAndMidBossCauses({
      causes,
      team,
      own,
      enemy,
      isBrawlMode,
    })
    addLaningAndEconomyCauses({
      causes,
      team,
      lanes,
      goldSources,
      own,
      enemy,
    })
    addCombatAndTavernCauses({ causes, own, enemy, durationMin })
  }

  if (causes.length === 0)
    causes.push(buildFallbackCause(team, winningTeam, own, enemy))

  return causes
    .sort((a, b) => b.impactScore - a.impactScore)
    .slice(0, 4)
}

/**
 * Pure entry point that synthesizes the complete match overview:
 * 6-pillar S+..F ratings, MVP/SVP/Ruiner verdicts, uniform ΔNW(t) timeline,
 * turning point, Flex-slot deficit, 3-lane summary, gold sources, and ranked root causes.
 */
export function buildMatchOverview(params: {
  match: NormalizedMatch
  catalog: DeadlockCatalog
  heroBenchmarks?: Record<number, HeroRoleBenchmark> | null
}): MatchOverviewSummary {
  const { match, catalog, heroBenchmarks } = params
  const isBrawlMode = match.gameMode === 4
  const hardCcBySlot = computePlayerHardCcSecondsMap(match)
  const effectiveLaneByAccount = !isBrawlMode && match.durationS >= LANE_PHASE_CUTOFF_S
    ? computeEffectiveLaneMap(match)
    : new Map<number, number>()

  const ratingRes = computeMatchPlayerRatings({
    match,
    catalog,
    heroBenchmarks,
    hardCcBySlot,
    effectiveLaneByAccount,
  })
  const timeline = buildMatchTimeline(match)
  const events = buildTimelineEvents(match, isBrawlMode)
  const scenarioInfo = classifyMatchScenario(timeline, match.winningTeam)
  const turningPoint = findTurningPoint(match, timeline, events)
  const lanes = buildLaneSummaries(match, catalog, isBrawlMode, effectiveLaneByAccount)
  const goldSources = buildGoldSourcesComparison(match, isBrawlMode)
  const teams = buildTeamTotals(match, catalog, isBrawlMode, hardCcBySlot)
  const durationMin = Math.max(1, match.durationS / 60)

  const rootCauses0 = buildRootCausesForTeam({
    team: 0,
    teams,
    lanes,
    goldSources,
    turningPoint,
    winningTeam: match.winningTeam,
    isBrawlMode,
    durationMin,
  })
  const rootCauses1 = buildRootCausesForTeam({
    team: 1,
    teams,
    lanes,
    goldSources,
    turningPoint,
    winningTeam: match.winningTeam,
    isBrawlMode,
    durationMin,
  })

  return {
    isBrawlMode,
    usedHeroBenchmarks: ratingRes.usedHeroBenchmarks,
    scenario: scenarioInfo.scenario,
    scenarioLabel: scenarioInfo.scenarioLabel,
    scenarioDetail: scenarioInfo.scenarioDetail,
    peakLeadTeam0: scenarioInfo.peakLeadTeam0,
    peakLeadTeam1: scenarioInfo.peakLeadTeam1,
    turningPoint,
    teams,
    timeline,
    events,
    lanes,
    goldSources,
    rootCausesByTeam: [rootCauses0, rootCauses1],
    ratings: ratingRes.ratings,
    mvpAccountId: ratingRes.mvpAccountId,
    svpAccountId: ratingRes.svpAccountId,
    ruinerAccountIds: ratingRes.ruinerAccountIds,
  }
}
