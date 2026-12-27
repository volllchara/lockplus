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
import { LANE_PHASE_CUTOFF_S, MID_PHASE_CUTOFF_S } from '../constants/analysis-thresholds'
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
 * Samples a player's Net Worth at `targetS` using linear interpolation inside snapshot bounds
 * and carry-forward after the final snapshot (preventing fake -20k drops when a player abandons).
 */
export function samplePlayerNetWorthAtTime(
  snapshots: MatchPlayerStatSnapshot[] | undefined,
  targetS: number,
  finalNetWorth: number,
  durationS: number,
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
  if (lower)
    return Math.round(lower.netWorth)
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
  if (durationS - maxMin * 60 >= 15)
    sampleTimes.push(durationS)

  for (const timeS of sampleTimes) {
    let team0NetWorth = 0
    let team1NetWorth = 0
    for (const p of match.players) {
      const nw = samplePlayerNetWorthAtTime(p.statSnapshots, timeS, p.netWorth, durationS)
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
  leadAt9m: number
  maxAbsBefore20m: number
} {
  let peakLeadTeam0 = 0
  let peakLeadTeam1 = 0
  let leadAt9m = 0
  let maxAbsBefore20m = 0

  for (const pt of timeline) {
    if (pt.netWorthDiff > peakLeadTeam0)
      peakLeadTeam0 = pt.netWorthDiff
    if (-pt.netWorthDiff > peakLeadTeam1)
      peakLeadTeam1 = -pt.netWorthDiff
    if (pt.timeS <= LANE_PHASE_CUTOFF_S + 30)
      leadAt9m = pt.netWorthDiff
    if (pt.timeS <= MID_PHASE_CUTOFF_S)
      maxAbsBefore20m = Math.max(maxAbsBefore20m, Math.abs(pt.netWorthDiff))
  }
  return {
    peakLeadTeam0,
    peakLeadTeam1,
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
  const { peakLeadTeam0, peakLeadTeam1, leadAt9m, maxAbsBefore20m } = scanTimelinePeaks(timeline)
  const losingTeam: 0 | 1 = winningTeam === 0
    ? 1
    : 0
  const losingPeak = losingTeam === 0
    ? peakLeadTeam0
    : peakLeadTeam1
  const winnerSign = winningTeam === 0
    ? 1
    : -1
  const winnerLeadAt9m = leadAt9m * winnerSign

  if (losingPeak >= 5000) {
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
  if (winnerLeadAt9m >= 1500) {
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

function findBestSwingWindow(
  timeline: MatchTimelinePoint[],
  winnerSign: number,
): { bestSwing: number, bestStart: MatchTimelinePoint | null, bestEnd: MatchTimelinePoint | null } {
  let bestSwing = 0
  let bestStart: MatchTimelinePoint | null = null
  let bestEnd: MatchTimelinePoint | null = null

  for (let i = 0; i < timeline.length; i++) {
    const start = timeline[i]!
    for (let j = i + 1; j < timeline.length; j++) {
      const end = timeline[j]!
      const dt = end.timeS - start.timeS
      if (dt < 90)
        continue
      if (dt > 300)
        break
      const swing = (end.netWorthDiff - start.netWorthDiff) * winnerSign
      if (swing > bestSwing) {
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

function accumulatePlayerIntoTeam(
  t: TeamOverviewTotals,
  p: MatchPlayer,
  match: NormalizedMatch,
  hardCcBySlot: Map<number, number>,
  isBrawlMode: boolean,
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
    if (!isBrawlMode && overlapsEnemyMidBossKill(d.gameTimeS, d.deathDurationS, match, p.team))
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
  isBrawlMode: boolean,
  hardCcBySlot: Map<number, number>,
): [TeamOverviewTotals, TeamOverviewTotals] {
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
    accumulatePlayerIntoTeam(totals[p.team], p, match, hardCcBySlot, isBrawlMode)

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

  const biggestLeak = soulSources[0]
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
}): void {
  const { causes, own, enemy } = params

  const deadGapS = own.totalDeadTimeS - enemy.totalDeadTimeS
  const lateDeathGap = own.lateDeaths - enemy.lateDeaths
  if (deadGapS >= 120 || lateDeathGap >= 4) {
    const metricLabel = deadGapS > 0
      ? `+${formatDurationShort(deadGapS)} в таверне`
      : `+${lateDeathGap} поздних смертей`
    causes.push({
      id: 'tavern-time',
      category: 'combat',
      severity: deadGapS >= 240 || lateDeathGap >= 6
        ? 'high'
        : 'medium',
      title: 'Критичное время в таверне и поздние смерти',
      metricLabel,
      detail: `Команда провела в таверне ${formatDurationShort(own.totalDeadTimeS)} против ${formatDurationShort(enemy.totalDeadTimeS)} (смертей после 20:00: ${own.lateDeaths} против ${enemy.lateDeaths}).`,
      impactScore: Math.round(Math.max(0, deadGapS) / 5 + Math.max(0, lateDeathGap) * 6),
    })
  }

  const ccGap = enemy.hardCcSeconds - own.hardCcSeconds
  if (ccGap >= 20 && enemy.hardCcSeconds >= 35) {
    causes.push({
      id: 'hard-cc-gap',
      category: 'combat',
      severity: ccGap >= 45
        ? 'high'
        : 'medium',
      title: 'Нехватка жесткого контроля (Hard CC)',
      metricLabel: `${own.hardCcSeconds}с vs ${enemy.hardCcSeconds}с CC`,
      detail: `Соперник выдал на ${ccGap.toFixed(0)} с больше Hard CC (Stun/Silence/Root/Tether/Sleep), удерживая инициативу в тимфайтах.`,
      impactScore: Math.round(ccGap * 0.9),
    })
  }

  const healGap = enemy.playerHealing - own.playerHealing
  const grossEnemyHeal = enemy.playerHealing + own.healPrevented
  const antiHealRatio = grossEnemyHeal > 0
    ? own.healPrevented / grossEnemyHeal
    : 1
  if (enemy.playerHealing >= 25000 && healGap >= 10000 && antiHealRatio < 0.25) {
    causes.push({
      id: 'anti-heal-deficit',
      category: 'combat',
      severity: healGap >= 25000
        ? 'high'
        : 'medium',
      title: 'Дефицит антихила против сустейна врага',
      metricLabel: `${own.healPrevented.toLocaleString('ru-RU')} антихила`,
      detail: `Соперник восстановил ${enemy.playerHealing.toLocaleString('ru-RU')} HP (+${healGap.toLocaleString('ru-RU')} к вашему хилу), при этом заблокировано только ${own.healPrevented.toLocaleString('ru-RU')} (${Math.round(antiHealRatio * 100)}%).`,
      impactScore: Math.round(healGap / 550),
    })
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
}): MatchRootCause[] {
  const { team, teams, lanes, goldSources, turningPoint, winningTeam, isBrawlMode } = params
  const own = teams[team]
  const enemy = teams[team === 0
    ? 1
    : 0]
  const causes: MatchRootCause[] = []

  if (turningPoint && team !== winningTeam) {
    causes.push({
      id: 'turning-point',
      category: 'turning_point',
      severity: turningPoint.swingSouls >= 6000
        ? 'high'
        : 'medium',
      title: `Переломное окно (${turningPoint.startMinute}-${turningPoint.endMinute} мин)`,
      metricLabel: `-${turningPoint.swingSouls.toLocaleString('ru-RU')} душ`,
      detail: turningPoint.events.length > 0
        ? `${turningPoint.summary} Ключевые события: ${turningPoint.events.join(', ')}.`
        : turningPoint.summary,
      impactScore: Math.round(turningPoint.swingSouls / 110),
    })
  }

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
  addCombatAndTavernCauses({ causes, own, enemy })

  if (causes.length === 0) {
    const dmgGap = enemy.playerDamage - own.playerDamage
    causes.push({
      id: 'overall-balance',
      category: 'combat',
      severity: 'low',
      title: team === winningTeam
        ? 'Уверенный контроль по всем макро-осям'
        : 'Матч без критического провала по одной оси',
      metricLabel: `${own.kills}/${own.deaths} K/D`,
      detail: dmgGap > 0
        ? `Соперник обошел по командному урону на ${dmgGap.toLocaleString('ru-RU')} и точнее реализовал ключевые драки.`
        : 'Основные показатели были близки - исход решили тайминги позиционирования и фокус целей.',
      impactScore: 10,
    })
  }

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
  const teams = buildTeamTotals(match, isBrawlMode, hardCcBySlot)

  const rootCauses0 = buildRootCausesForTeam({
    team: 0,
    teams,
    lanes,
    goldSources,
    turningPoint,
    winningTeam: match.winningTeam,
    isBrawlMode,
  })
  const rootCauses1 = buildRootCausesForTeam({
    team: 1,
    teams,
    lanes,
    goldSources,
    turningPoint,
    winningTeam: match.winningTeam,
    isBrawlMode,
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
