import type {
  DeadlockCatalog,
  HeroRoleBenchmark,
  MatchLaneSummary,
  MatchOverviewSummary,
  MatchPlayer,
  MatchPlayerStatSnapshot,
  MatchScenarioKind,
  MatchTimelineEvent,
  MatchTimelinePoint,
  MatchTurningPoint,
  NormalizedMatch,
  TeamGoldSourceRow,
  TeamOverviewTotals,
} from '../types/deadlock'
import { LANE_PHASE_CUTOFF_S, MID_PHASE_CUTOFF_S } from '../constants/analysis-thresholds'
import { formatSharedNumber, translateAnalyzer } from '../i18n'
import { projectWorldToMinimapNorm, resolveMapRadius } from '../utils/map'
import { extractPlayerGoldSources, overlapsEnemyMidBossKill } from './coaching'
import { computeEffectiveLaneMap, interpolateSnapshotAtTime, resolveGuardianOutcome } from './coaching-laning'
import { computeMatchPlayerRatings, computePlayerHardCcSecondsMap } from './match-ratings'
import { buildRootCausesByTeam } from './match-root-causes'
import { computeEffectiveDeathDurationS, countPermanentBuffs, findBracketingSnapshots } from './player-helpers'

function formatTeamLabel(team: 0 | 1): string {
  return team === 0
    ? 'Hidden King'
    : 'Archmother'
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

function buildTimelineEvents(match: NormalizedMatch, isBrawlMode: boolean): MatchTimelineEvent[] {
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
        ? translateAnalyzer('matchOverview.rejuvenatorSteal', {
            team: formatTeamLabel(beneficiary),
          })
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
      scenarioLabel: translateAnalyzer('matchOverview.scenarioComebackLabel'),
      scenarioDetail: translateAnalyzer('matchOverview.scenarioComebackDetail', {
        team: formatTeamLabel(losingTeam),
        souls: formatSharedNumber(losingPeak),
      }),
      peakLeadTeam0,
      peakLeadTeam1,
    }
  }
  if (maxAbsBefore20m <= 5000 && (timeline.at(-1)?.timeS ?? 0) >= MID_PHASE_CUTOFF_S) {
    return {
      scenario: 'close_late',
      scenarioLabel: translateAnalyzer('matchOverview.scenarioCloseLabel'),
      scenarioDetail: translateAnalyzer('matchOverview.scenarioCloseDetail'),
      peakLeadTeam0,
      peakLeadTeam1,
    }
  }
  if (winnerLeadAt9m >= 2200) {
    return {
      scenario: 'snowball',
      scenarioLabel: translateAnalyzer('matchOverview.scenarioSnowballLabel'),
      scenarioDetail: translateAnalyzer('matchOverview.scenarioSnowballDetail', {
        team: formatTeamLabel(winningTeam),
        souls: formatSharedNumber(Math.round(winnerLeadAt9m)),
      }),
      peakLeadTeam0,
      peakLeadTeam1,
    }
  }
  return {
    scenario: 'close_late',
    scenarioLabel: translateAnalyzer('matchOverview.scenarioMidgameLabel'),
    scenarioDetail: translateAnalyzer('matchOverview.scenarioMidgameDetail', {
      team: formatTeamLabel(winningTeam),
    }),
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
    .map(e => translateAnalyzer('matchOverview.eventAtMin', { label: e.label, minute: e.minute }))

  const losingTeam: 0 | 1 = match.winningTeam === 0
    ? 1
    : 0
  const losingDeathsInWindow = countTeamDeathsInWindow(match.players, losingTeam, bestStart.timeS, bestEnd.timeS)
  if (losingDeathsInWindow >= 3) {
    windowEvents.unshift(
      translateAnalyzer(
        'matchOverview.deathsInWindow',
        {
          count: formatSharedNumber(losingDeathsInWindow),
          team: formatTeamLabel(losingTeam),
        },
        losingDeathsInWindow,
      ),
    )
  }

  return {
    startMinute: bestStart.minute,
    endMinute: bestEnd.minute,
    startTimeS: bestStart.timeS,
    endTimeS: bestEnd.timeS,
    swingSouls: Math.round(bestSwing),
    winningTeam: match.winningTeam,
    summary: translateAnalyzer('matchOverview.turningPointSummary', {
      start: bestStart.minute,
      end: bestEnd.minute,
      souls: formatSharedNumber(Math.round(bestSwing)),
      team: formatTeamLabel(match.winningTeam),
    }),
    events: windowEvents.slice(0, 4),
  }
}

/**
 * Integrates exact minutes each team spent holding fewer unlocked Flex Slots than the opponent.
 */
export function computeFlexSlotDeficitMinutes(match: NormalizedMatch): [number, number] {
  const durationS = Math.max(1, match.durationS)
  const precomputed = match.walkerUnlockTimesByTeam
  const team0Unlocks = precomputed
    ? precomputed[0].slice(0, 3)
    : (match.objectives ?? [])
        .filter(o => o.team === 1 && o.kind === 'walker' && o.destroyedTimeS > 0)
        .map(o => o.destroyedTimeS)
        .sort((a, b) => a - b)
        .slice(0, 3)
  const team1Unlocks = precomputed
    ? precomputed[1].slice(0, 3)
    : (match.objectives ?? [])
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
    laneName: catalog.lanes?.[laneIndex]?.name ?? translateAnalyzer('matchOverview.laneFallback', { lane: laneIndex }),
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
      label: translateAnalyzer('matchOverview.goldLaneCreeps'),
      team0Value: t0.lane,
      team1Value: t1.lane,
      diff: t0.lane - t1.lane,
      unit: 'souls',
    },
    {
      key: 'neutrals',
      label: translateAnalyzer('matchOverview.goldNeutrals'),
      team0Value: t0.neutrals,
      team1Value: t1.neutrals,
      diff: t0.neutrals - t1.neutrals,
      unit: 'souls',
    },
    {
      key: 'kills',
      label: translateAnalyzer('matchOverview.goldKillsAssists'),
      team0Value: t0.kills,
      team1Value: t1.kills,
      diff: t0.kills - t1.kills,
      unit: 'souls',
    },
    {
      key: 'objectives',
      label: translateAnalyzer('matchOverview.goldObjectives'),
      team0Value: t0.objectives,
      team1Value: t1.objectives,
      diff: t0.objectives - t1.objectives,
      unit: 'souls',
    },
    {
      key: 'breakables',
      label: translateAnalyzer('matchOverview.goldBreakablesUrn'),
      team0Value: t0.breakables,
      team1Value: t1.breakables,
      diff: t0.breakables - t1.breakables,
      unit: 'souls',
    },
    {
      key: 'deathLoss',
      label: translateAnalyzer('matchOverview.goldDeathLoss'),
      team0Value: t0.deathLoss,
      team1Value: t1.deathLoss,
      diff: t1.deathLoss - t0.deathLoss,
      unit: 'souls',
    },
    {
      key: 'denies',
      label: translateAnalyzer('matchOverview.goldDenies'),
      team0Value: t0.denies,
      team1Value: t1.denies,
      diff: t0.denies - t1.denies,
      unit: 'count',
    },
  ]
  if (!isBrawlMode) {
    rows.push({
      key: 'buffs',
      label: translateAnalyzer('matchOverview.goldStatueBuffs'),
      team0Value: t0.buffs,
      team1Value: t1.buffs,
      diff: t0.buffs - t1.buffs,
      unit: 'count',
    })
  }
  return rows.filter(r => r.team0Value > 0 || r.team1Value > 0)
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
  t.permanentBuffs += countPermanentBuffs(p)

  for (const d of p.deathDetails ?? []) {
    t.totalDeadTimeS += Math.round(computeEffectiveDeathDurationS(d, match.durationS))
    if (d.gameTimeS > MID_PHASE_CUTOFF_S)
      t.lateDeaths += 1
    const deathPosNorm = d.deathPos
      ? projectWorldToMinimapNorm(d.deathPos, mapRadius)
      : null
    if (!isBrawlMode && overlapsEnemyMidBossKill(d.gameTimeS, d.deathDurationS, match, p.team, deathPosNorm))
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
  const mapRadius = resolveMapRadius(catalog)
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

  const peakLeadLoser = match.winningTeam === 0
    ? scenarioInfo.peakLeadTeam1
    : scenarioInfo.peakLeadTeam0

  const rootCausesByTeam = buildRootCausesByTeam({
    teams,
    lanes,
    goldSources,
    turningPoint,
    scenario: scenarioInfo.scenario,
    peakLeadLoser,
    winningTeam: match.winningTeam,
    isBrawlMode,
    durationMin,
    ratings: ratingRes.ratings,
    mvpAccountId: ratingRes.mvpAccountId,
    catalog,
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
    rootCausesByTeam,
    ratings: ratingRes.ratings,
    mvpAccountId: ratingRes.mvpAccountId,
    svpAccountId: ratingRes.svpAccountId,
    ruinerAccountIds: ratingRes.ruinerAccountIds,
  }
}
