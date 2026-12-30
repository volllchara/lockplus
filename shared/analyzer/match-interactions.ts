import type {
  DeadlockCatalog,
  MatchMapObjectiveState,
  MatchOverviewInteractions,
  MatchPlayer,
  MatchPlayerStatSnapshot,
  MatchReplayEvent,
  MatchReplayPlayerPath,
  MatchReplayPlayerSnapshot,
  MatchReplayPlayerState,
  NormalizedMatch,
} from '../types/deadlock'
import { DEFAULT_MAP_RADIUS } from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'
import { isCorruptedReplacementPair, isEventOrBrokerItem } from './item-eligibility'

function parseLaneFromObjectiveKey(key: string): number | null {
  const match = /_(\d+)$/.exec(key)
  if (!match)
    return null
  const num = Number(match[1])
  return Number.isInteger(num) && num > 0
    ? num
    : null
}

function buildMapObjectives(match: NormalizedMatch, catalog: DeadlockCatalog): MatchMapObjectiveState[] {
  const markers = catalog.map?.objectiveMarkers ?? []
  if (markers.length === 0)
    return []

  const byExact = new Map<string, number>()
  const byFallback = new Map<string, number[]>()

  for (const obj of match.objectives ?? []) {
    if (obj.destroyedTimeS <= 0)
      continue
    if (
      obj.kind !== 'core'
      && obj.kind !== 'titan'
      && obj.kind !== 'guardian'
      && obj.kind !== 'walker'
      && obj.kind !== 'base_guardian'
      && obj.kind !== 'shrine'
    ) {
      continue
    }
    const normalizedKind = obj.kind === 'titan'
      ? 'core'
      : obj.kind
    if (obj.lane !== null)
      byExact.set(`${obj.team}:${normalizedKind}:${obj.lane}`, obj.destroyedTimeS)
    const fbKey = `${obj.team}:${normalizedKind}`
    const list = byFallback.get(fbKey) ?? []
    list.push(obj.destroyedTimeS)
    byFallback.set(fbKey, list)
  }

  for (const list of byFallback.values())
    list.sort((a, b) => a - b)

  const usedFb = new Map<string, number>()
  return markers.map((m) => {
    const lane = parseLaneFromObjectiveKey(m.key)
    const exact = lane !== null
      ? byExact.get(`${m.team}:${m.kind}:${lane}`)
      : undefined
    let destroyedTimeS = exact ?? null
    if (destroyedTimeS === null && lane === null) {
      const fbKey = `${m.team}:${m.kind}`
      const idx = usedFb.get(fbKey) ?? 0
      usedFb.set(fbKey, idx + 1)
      destroyedTimeS = byFallback.get(fbKey)?.[idx] ?? null
    }
    return {
      key: m.key,
      team: m.team,
      kind: m.kind,
      lane,
      xNorm: m.xNorm,
      yNorm: m.yNorm,
      destroyedTimeS,
    }
  })
}

const MAX_MINIMAP_RADIAL_NORM = 0.455

function normalizePos(pos: { x: number, y: number } | null | undefined, radius: number): { xNorm: number, yNorm: number } | null {
  if (!pos)
    return null
  const rawX = (pos.x + radius) / (2 * radius)
  const rawY = 1 - (pos.y + radius) / (2 * radius)
  const dx = rawX - 0.5
  const dy = rawY - 0.5
  const dist = Math.hypot(dx, dy)
  if (dist > MAX_MINIMAP_RADIAL_NORM && dist > 0) {
    const scale = MAX_MINIMAP_RADIAL_NORM / dist
    return {
      xNorm: Number((0.5 + dx * scale).toFixed(4)),
      yNorm: Number((0.5 + dy * scale).toFixed(4)),
    }
  }
  return {
    xNorm: Number(rawX.toFixed(4)),
    yNorm: Number(rawY.toFixed(4)),
  }
}

function collectPlayerItemAndAbilityEvents(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  out: Array<Omit<MatchReplayEvent, 'id'>>,
): void {
  for (const entry of player.items) {
    const item = catalog.items[entry.itemId]
    const isEvent = isEventOrBrokerItem(item)
    if (!item || (!item.shopable && !isEvent))
      continue
    const replacedByCorruption = isCorruptedReplacementPair(entry, player.items)
    out.push({
      timeS: entry.gameTimeS,
      kind: 'purchase',
      team: player.team,
      actorAccountId: player.accountId,
      itemName: item.name,
      itemImage: item.shopImage || item.image,
      label: entry.isCorrupted
        ? `Осквернил ${item.name}`
        : isEvent
          ? `Получил ${item.name}`
          : `Купил ${item.name}`,
    })
    if (entry.soldTimeS > 0 && !entry.isUpgraded && !entry.isCorrupted && !replacedByCorruption) {
      out.push({
        timeS: entry.soldTimeS,
        kind: 'sell',
        team: player.team,
        actorAccountId: player.accountId,
        itemName: item.name,
        itemImage: item.shopImage || item.image,
        label: `Продал ${item.name}`,
      })
    }
  }

  for (const step of player.abilityOrder ?? []) {
    const ab = catalog.abilities?.[step.abilityId]
    const abName = ab?.name ?? `Способность #${step.abilityId}`
    out.push({
      timeS: step.gameTimeS,
      kind: 'ability',
      team: player.team,
      actorAccountId: player.accountId,
      abilityName: abName,
      abilityImage: ab?.image || '',
      abilityLevel: step.level,
      label: step.level === 1
        ? `Открыл ${abName}`
        : `Улучшил ${abName} (ур. ${step.level})`,
    })
  }
}

function collectKillEvents(
  match: NormalizedMatch,
  catalog: DeadlockCatalog,
  out: Array<Omit<MatchReplayEvent, 'id'>>,
): void {
  const rawRadius = catalog.map?.radius
  const radius = typeof rawRadius === 'number' && rawRadius > 0
    ? rawRadius
    : DEFAULT_MAP_RADIUS
  const playerBySlot = new Map(match.players.map(p => [p.playerSlot, p]))

  for (const victim of match.players) {
    for (const d of victim.deathDetails ?? []) {
      const killer = playerBySlot.get(d.killerSlot)
      const pos = normalizePos(d.deathPos, radius)
      const victimHero = catalog.heroes[victim.heroId]?.name ?? victim.personaName
      const fallbackTeam: 0 | 1 = victim.team === 0
        ? 1
        : 0
      out.push({
        timeS: d.gameTimeS,
        kind: 'kill',
        team: killer?.team ?? fallbackTeam,
        actorAccountId: killer?.accountId ?? null,
        targetAccountId: victim.accountId,
        label: `Убил ${victimHero}`,
        xNorm: pos?.xNorm ?? null,
        yNorm: pos?.yNorm ?? null,
      })
    }
  }
}

const STRUCTURE_EVENT_LABELS: Record<string, string> = {
  guardian: 'Guardian',
  walker: 'Walker',
  shrine: 'Shrine',
}

function collectObjectiveAndMidBossEvents(
  match: NormalizedMatch,
  out: Array<Omit<MatchReplayEvent, 'id'>>,
): void {
  for (const obj of match.objectives ?? []) {
    const labelName = STRUCTURE_EVENT_LABELS[obj.kind]
    if (obj.destroyedTimeS <= 0 || !labelName)
      continue
    const attacker: 0 | 1 = obj.team === 0
      ? 1
      : 0
    out.push({
      timeS: obj.destroyedTimeS,
      kind: 'objective',
      team: attacker,
      actorAccountId: null,
      label: `Уничтожен ${labelName}`,
    })
  }

  for (const mb of match.midBoss ?? []) {
    const isSteal = mb.teamClaimed !== null && mb.teamClaimed !== mb.teamKilled
    const beneficiary = mb.teamClaimed ?? mb.teamKilled
    out.push({
      timeS: mb.destroyedTimeS,
      kind: 'mid_boss',
      team: beneficiary,
      actorAccountId: null,
      label: isSteal
        ? 'Украден Rejuvenator (Mid-Boss)'
        : 'Забран Mid-Boss и Rejuvenator',
    })
  }
}

function buildReplayEvents(match: NormalizedMatch, catalog: DeadlockCatalog): MatchReplayEvent[] {
  const raw: Array<Omit<MatchReplayEvent, 'id'>> = []
  for (const player of match.players)
    collectPlayerItemAndAbilityEvents(player, catalog, raw)
  collectKillEvents(match, catalog, raw)
  collectObjectiveAndMidBossEvents(match, raw)

  raw.sort((a, b) => a.timeS - b.timeS)
  return raw.map((ev, idx) => ({ id: idx + 1, ...ev }))
}

function samplePlayerSnapshot(
  player: MatchPlayer,
  targetS: number,
  durationS: number,
): MatchReplayPlayerSnapshot {
  const snaps = player.statSnapshots
  if (targetS >= durationS - 1 || !snaps || snaps.length === 0) {
    const ratio = durationS > 0
      ? clamp(targetS / durationS, 0, 1)
      : 1
    return {
      minute: Math.round(targetS / 60),
      timeS: targetS,
      kills: Math.round(player.kills * ratio),
      deaths: Math.round(player.deaths * ratio),
      assists: Math.round(player.assists * ratio),
      netWorth: Math.round(player.netWorth * ratio),
      creepKills: Math.round((player.totals.creepKills ?? player.lastHits) * ratio),
      denies: Math.round(player.denies * ratio),
      playerDamage: Math.round(player.totals.playerDamage * ratio),
    }
  }

  let lower: MatchPlayerStatSnapshot | null = null
  let upper: MatchPlayerStatSnapshot | null = null
  for (const s of snaps) {
    if (s.timeStampS <= targetS && (!lower || s.timeStampS >= lower.timeStampS))
      lower = s
    if (s.timeStampS >= targetS && (!upper || s.timeStampS <= upper.timeStampS))
      upper = s
  }

  if (lower && upper && lower.timeStampS !== upper.timeStampS) {
    const t = (targetS - lower.timeStampS) / (upper.timeStampS - lower.timeStampS)
    const lerp = (a: number, b: number) => Math.round(a + (b - a) * t)
    return {
      minute: Math.round(targetS / 60),
      timeS: targetS,
      kills: lerp(lower.kills, upper.kills),
      deaths: lerp(lower.deaths, upper.deaths),
      assists: lerp(lower.assists, upper.assists),
      netWorth: lerp(lower.netWorth, upper.netWorth),
      creepKills: lerp(lower.creepKills, upper.creepKills),
      denies: lerp(lower.denies, upper.denies),
      playerDamage: lerp(lower.playerDamage, upper.playerDamage),
    }
  }

  const snap = lower ?? upper!
  const scale = !lower && upper && upper.timeStampS > 0
    ? clamp(targetS / upper.timeStampS, 0, 1)
    : 1
  return {
    minute: Math.round(targetS / 60),
    timeS: targetS,
    kills: Math.round(snap.kills * scale),
    deaths: Math.round(snap.deaths * scale),
    assists: Math.round(snap.assists * scale),
    netWorth: Math.round(snap.netWorth * scale),
    creepKills: Math.round(snap.creepKills * scale),
    denies: Math.round(snap.denies * scale),
    playerDamage: Math.round(snap.playerDamage * scale),
  }
}

function buildPlayerStates(match: NormalizedMatch): MatchReplayPlayerState[] {
  const durationS = Math.max(60, match.durationS)
  const times: number[] = []
  for (let t = 0; t < durationS; t += 60)
    times.push(t)
  if (times.at(-1) !== durationS)
    times.push(durationS)

  return match.players.map(player => ({
    accountId: player.accountId,
    team: player.team,
    assignedLane: player.assignedLane,
    snapshots: times.map(t => samplePlayerSnapshot(player, t, durationS)),
  }))
}

function buildReplayPaths(match: NormalizedMatch): {
  hasMovementPaths: boolean
  pathStepS: number
  paths: MatchReplayPlayerPath[]
} {
  const mp = match.matchPaths
  if (!mp || mp.players.length === 0)
    return { hasMovementPaths: false, pathStepS: 5, paths: [] }

  const playerBySlot = new Map(match.players.map(p => [p.playerSlot, p]))
  const paths: MatchReplayPlayerPath[] = []
  for (const entry of mp.players) {
    const player = playerBySlot.get(entry.playerSlot)
    if (!player)
      continue
    paths.push({
      accountId: player.accountId,
      team: player.team,
      lane: player.assignedLane,
      frames: entry.samples,
    })
  }
  return {
    hasMovementPaths: paths.length > 0,
    pathStepS: mp.stepS,
    paths,
  }
}

/**
 * Builds the Statlocker-style interactive replay payload:
 * moving hero trajectories (`match_paths`), lane-accurate objectives,
 * rich Events feed (purchases/sales/abilities/kills/objectives), and live Stats/Net Worth frames.
 */
export function buildMatchOverviewInteractions(params: {
  match: NormalizedMatch
  catalog: DeadlockCatalog
}): MatchOverviewInteractions {
  const { match, catalog } = params
  const mapObjectives = buildMapObjectives(match, catalog)
  const events = buildReplayEvents(match, catalog)
  const playerStates = buildPlayerStates(match)
  const { hasMovementPaths, pathStepS, paths } = buildReplayPaths(match)

  return {
    mapImage: catalog.map?.midImage || null,
    mapObjectives,
    ziplinePaths: catalog.map?.ziplinePaths,
    hasMovementPaths,
    pathStepS,
    paths,
    events,
    playerStates,
  }
}
