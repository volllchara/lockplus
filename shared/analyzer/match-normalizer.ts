import type {
  DamageMatrixDealer,
  DamageMatrixSourceEntry,
  MatchMidBossEvent,
  MatchObjectiveEvent,
  MatchObjectiveKind,
  MatchPlayerAbilityStep,
  MatchPlayerBuffSummary,
  MatchPlayerCustomStats,
  MatchPlayerDeathDetail,
  MatchPlayerItem,
  MatchPlayerStatSnapshot,
  MatchPlayerTotals,
  NormalizedMatchPathPlayer,
  NormalizedMatchPaths,
} from '../types/deadlock'

import {
  CORRUPTED_UPGRADE_INFO_BIT,
  DEFAULT_MAP_RADIUS,
  FOUNTAIN_REGEN_SOURCE,
  LANE_PHASE_CUTOFF_S,
  MID_PHASE_CUTOFF_S,
  SUMMARY_DAMAGE_SOURCE_NAMES,
} from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'

export { LANE_PHASE_CUTOFF_S, MID_PHASE_CUTOFF_S }

const KEPT_DAMAGE_MATRIX_STAT_TYPES = new Set([0, 1, 2, 3, 4, 5, 6, 7])
const SPECIFIC_SOURCE_MIN_DAMAGE = 50

export interface RawDamageMatrixPayload {
  sample_time_s?: number[]
  damage_dealers?: Array<{
    dealer_player_slot: number
    damage_sources?: Array<{
      source_details_index: number
      damage_to_players?: Array<{
        target_player_slot: number
        damage?: number[]
      }>
    }>
  }>
  source_details?: {
    stat_type?: number[]
    source_name?: string[]
  }
}

export interface RawObjectivePayload {
  team?: number
  team_objective_id?: number
  destroyed_time_s?: number
  first_damage_time_s?: number
  player_damage?: number
  creep_damage?: number
}

export interface RawMidBossPayload {
  team_killed?: number
  team_claimed?: number
  destroyed_time_s?: number
}

export interface RawPlayerItemPayload {
  item_id: number
  game_time_s?: number
  sold_time_s?: number
  upgrade_id?: number
  flags?: number
  imbued_ability_id?: number
  upgrade_info?: number
}

interface RawGoldSourcePayload {
  source?: number
  kills?: number | null
  damage?: number | null
  gold?: number | null
  gold_orbs?: number | null
}

interface RawCustomStatValuePayload {
  id?: number
  value?: number
}

export interface RawPlayerStatPayload {
  time_stamp_s?: number
  net_worth?: number
  level?: number
  kills?: number
  deaths?: number
  assists?: number
  creep_kills?: number
  neutral_kills?: number
  possible_creeps?: number
  denies?: number
  player_damage?: number
  player_damage_taken?: number
  creep_damage?: number
  neutral_damage?: number
  boss_damage?: number
  player_healing?: number
  self_healing?: number
  teammate_healing?: number
  heal_prevented?: number
  heal_lost?: number
  damage_mitigated?: number
  damage_absorbed?: number
  player_barriering?: number
  max_health?: number
  weapon_power?: number
  tech_power?: number
  bullet_kills?: number
  ability_kills?: number
  melee_kills?: number
  shots_hit?: number
  shots_missed?: number
  hero_bullets_hit?: number
  hero_bullets_hit_crit?: number
  gold_lane_creep?: number
  gold_lane_creep_orbs?: number
  gold_neutral_creep?: number
  gold_neutral_creep_orbs?: number
  gold_player?: number
  gold_player_orbs?: number
  gold_boss?: number
  gold_boss_orb?: number
  gold_treasure?: number
  gold_denied?: number
  gold_death_loss?: number
  gold_sources?: RawGoldSourcePayload[]
  custom_user_stats?: RawCustomStatValuePayload[]
}

export interface RawDeathDetailPayload {
  game_time_s?: number
  time_to_kill_s?: number
  killer_player_slot?: number
  death_duration_s?: number
  death_pos?: { x?: number, y?: number, z?: number } | null
  killer_pos?: { x?: number, y?: number, z?: number } | null
}

export interface RawPowerUpBuffPayload {
  type?: string
  value?: number
  is_permanent?: boolean
  pickup_times_s?: number[]
  pickup_stat_values?: number[]
}

export interface RawMatchPathEntry {
  player_slot?: number
  x_pos?: number[]
  y_pos?: number[]
  health?: number[]
}

export interface RawMatchPathsPayload {
  interval_s?: number
  x_resolution?: number
  y_resolution?: number
  x_min?: number
  x_max?: number
  y_min?: number
  y_max?: number
  paths?: RawMatchPathEntry[]
}

/**
 * Computes a UTC-midnight-quantized `min_unix_timestamp` window that respects the latest
 * major Deadlock patch day (avoiding stale pre-patch stats while waiting `minPatchAgeDays`
 * for fresh patch samples to stabilize).
 */
export function computePatchAwareMinTimestamp(
  latestBigPatchTs: number | null | undefined,
  options: { nowMs?: number, maxDays?: number, minPatchAgeDays?: number } = {},
): number {
  const { nowMs = Date.now(), maxDays = 30, minPatchAgeDays = 3 } = options
  const nowDayStartS = Math.floor(nowMs / 86_400_000) * 86_400
  const fallbackWindowS = nowDayStartS - maxDays * 86_400

  if (typeof latestBigPatchTs !== 'number' || !Number.isFinite(latestBigPatchTs) || latestBigPatchTs <= 0) {
    return fallbackWindowS
  }

  const nowS = Math.floor(nowMs / 1000)
  const patchAgeS = nowS - latestBigPatchTs
  if (patchAgeS < minPatchAgeDays * 86_400) {
    return fallbackWindowS
  }

  const patchDayStartS = Math.floor(latestBigPatchTs / 86_400) * 86_400
  return Math.max(fallbackWindowS, patchDayStartS)
}

/**
 * Extracts the latest valid Unix timestamp (seconds) from `/v1/patches/big-days` ISO strings,
 * independent of sort order.
 */
export function parseLatestBigPatchTimestamp(isoDates: string[] | null | undefined): number | null {
  if (!Array.isArray(isoDates) || isoDates.length === 0)
    return null
  let latestS = 0
  for (const iso of isoDates) {
    const ms = Date.parse(iso)
    if (Number.isFinite(ms) && ms > 0) {
      const s = Math.floor(ms / 1000)
      if (s > latestS)
        latestS = s
    }
  }
  return latestS > 0
    ? latestS
    : null
}

/**
 * Slices a right-aligned cumulative `damage_matrix` time-series against `sample_time_s`
 * into Lane (0..9m), Mid (9..20m), and Late (20m+) deltas that sum exactly to `finalValue`.
 */
export function sliceDamageMatrixSeries(
  values: number[],
  sampleTimesS: number[],
  laneCutoffS = LANE_PHASE_CUTOFF_S,
  midCutoffS = MID_PHASE_CUTOFF_S,
): Omit<DamageMatrixSourceEntry, 'targetSlot'> {
  if (values.length === 0) {
    return { finalValue: 0 }
  }
  const finalValue = values[values.length - 1] ?? 0
  if (sampleTimesS.length === 0) {
    return { finalValue }
  }

  const offset = Math.max(0, sampleTimesS.length - values.length)
  const valStart = Math.max(0, values.length - sampleTimesS.length)
  let valAtLane = 0
  let valAtMid = 0

  for (let j = valStart; j < values.length; j++) {
    const t = sampleTimesS[offset + (j - valStart)]
    if (t === undefined)
      continue
    const val = values[j] ?? 0
    if (t <= laneCutoffS) {
      valAtLane = val
    }
    if (t <= midCutoffS) {
      valAtMid = val
    }
  }

  const clampedFinal = Math.max(0, finalValue)
  const laneValue = Math.min(clampedFinal, Math.max(0, valAtLane))
  const cappedMid = Math.min(clampedFinal, Math.max(laneValue, valAtMid))
  const midValue = cappedMid - laneValue
  const lateValue = Math.max(0, clampedFinal - cappedMid)

  return {
    finalValue,
    laneValue,
    midValue,
    lateValue,
  }
}

function shouldKeepDamageSource(statType: number, sourceName: string): boolean {
  if (!KEPT_DAMAGE_MATRIX_STAT_TYPES.has(statType))
    return false
  if (statType === 5 && sourceName === FOUNTAIN_REGEN_SOURCE)
    return false
  return true
}

function normalizeSourceTargets(
  statType: number,
  sourceName: string,
  rawTargets: Array<{ target_player_slot: number, damage?: number[] }>,
  sampleTimesS: number[],
): DamageMatrixSourceEntry[] {
  const isSpecificDamageRow
    = (statType === 0 || statType === 3) && !SUMMARY_DAMAGE_SOURCE_NAMES.has(sourceName)
  const minVal = isSpecificDamageRow ? SPECIFIC_SOURCE_MIN_DAMAGE : 1

  const targets: DamageMatrixSourceEntry[] = []
  for (const tp of rawTargets) {
    const sliced = sliceDamageMatrixSeries(tp.damage ?? [], sampleTimesS)
    if (sliced.finalValue < minVal)
      continue
    targets.push({
      targetSlot: tp.target_player_slot,
      ...sliced,
    })
  }
  return targets
}

/**
 * Normalizes Valve's `damage_matrix` retaining `stat_type` 0..7 with right-aligned phase slices
 * while stripping fountain regen noise.
 */
export function normalizeDamageMatrix(raw: RawDamageMatrixPayload | undefined): DamageMatrixDealer[] {
  if (!raw?.damage_dealers || !raw.source_details?.stat_type || !raw.source_details?.source_name) {
    return []
  }

  const statTypes = raw.source_details.stat_type
  const sourceNames = raw.source_details.source_name
  const sampleTimesS = Array.isArray(raw.sample_time_s)
    ? raw.sample_time_s
    : []
  const result: DamageMatrixDealer[] = []

  for (const dealer of raw.damage_dealers) {
    const sources: DamageMatrixDealer['sources'] = []
    for (const src of dealer.damage_sources ?? []) {
      const statType = statTypes[src.source_details_index]
      const sourceName = sourceNames[src.source_details_index]
      if (statType === undefined || !sourceName || !shouldKeepDamageSource(statType, sourceName))
        continue

      const targets = normalizeSourceTargets(
        statType,
        sourceName,
        src.damage_to_players ?? [],
        sampleTimesS,
      )
      if (targets.length > 0) {
        sources.push({ statType, sourceName, targets })
      }
    }

    if (sources.length > 0) {
      result.push({ dealerSlot: dealer.dealer_player_slot, sources })
    }
  }

  return result
}

function classifyObjective(id: number): { kind: MatchObjectiveKind, lane: number | null } {
  if (id === 0)
    return { kind: 'core', lane: null }
  if (id >= 1 && id <= 4)
    return { kind: 'guardian', lane: id }
  if (id >= 5 && id <= 8)
    return { kind: 'walker', lane: id - 4 }
  if (id === 9)
    return { kind: 'titan', lane: null }
  if (id === 10 || id === 11)
    return { kind: 'shrine', lane: null }
  return {
    kind: 'base_guardian',
    lane: id >= 12 && id <= 15
      ? id - 11
      : null,
  }
}

/**
 * Normalizes match objectives and computes exact 3-lane Deadlock Flex Slot unlocks
 * (9 base slots + 1 Flex Slot per enemy Walker destroyed, max 12 slots).
 */
export function normalizeObjectivesAndFlexSlots(
  rawObjectives: RawObjectivePayload[] | undefined,
): {
  objectives: MatchObjectiveEvent[]
  unlockedSlotsByTeam: [number, number] | undefined
  walkerUnlockTimesByTeam: [number[], number[]] | undefined
} {
  if (!Array.isArray(rawObjectives) || rawObjectives.length === 0) {
    return {
      objectives: [],
      unlockedSlotsByTeam: undefined,
      walkerUnlockTimesByTeam: undefined,
    }
  }

  const objectives: MatchObjectiveEvent[] = rawObjectives.map((raw) => {
    const id = raw.team_objective_id ?? 0
    const { kind, lane } = classifyObjective(id)
    return {
      team: raw.team === 1
        ? 1
        : 0,
      objectiveId: id,
      kind,
      lane,
      destroyedTimeS: raw.destroyed_time_s ?? 0,
      firstDamageTimeS: raw.first_damage_time_s ?? 0,
      playerDamage: raw.player_damage ?? 0,
      creepDamage: raw.creep_damage ?? 0,
    }
  })

  const team0WalkerTimes = objectives
    .filter(o => o.team === 1 && o.kind === 'walker' && o.destroyedTimeS > 0)
    .map(o => o.destroyedTimeS)
    .sort((a, b) => a - b)

  const team1WalkerTimes = objectives
    .filter(o => o.team === 0 && o.kind === 'walker' && o.destroyedTimeS > 0)
    .map(o => o.destroyedTimeS)
    .sort((a, b) => a - b)

  const unlockedSlotsByTeam: [number, number] = [
    Math.min(12, 9 + Math.min(3, team0WalkerTimes.length)),
    Math.min(12, 9 + Math.min(3, team1WalkerTimes.length)),
  ]

  return {
    objectives,
    unlockedSlotsByTeam,
    walkerUnlockTimesByTeam: [team0WalkerTimes, team1WalkerTimes],
  }
}

export function normalizeMidBossEvents(
  rawMidBoss: RawMidBossPayload[] | undefined,
): MatchMidBossEvent[] {
  if (!Array.isArray(rawMidBoss) || rawMidBoss.length === 0)
    return []

  const events: MatchMidBossEvent[] = []
  for (const mb of rawMidBoss) {
    const destroyedTimeS = mb.destroyed_time_s ?? 0
    if (destroyedTimeS <= 0)
      continue
    const teamKilled: 0 | 1 = mb.team_killed === 1
      ? 1
      : 0
    const teamClaimed: 0 | 1 | null = mb.team_claimed === 0
      ? 0
      : mb.team_claimed === 1
        ? 1
        : null
    events.push({
      teamKilled,
      teamClaimed,
      destroyedTimeS,
    })
  }
  return events.sort((a, b) => a.destroyedTimeS - b.destroyedTimeS)
}

function decodeAbilityLevelFromUpgradeInfo(upgradeInfo: number | undefined): number {
  const mask = ((upgradeInfo ?? 0) >>> 16) & 0xF
  if (mask === 1)
    return 1
  if (mask === 3)
    return 2
  if (mask === 7)
    return 3
  if (mask === 15)
    return 4
  let bits = 0
  let v = mask
  while (v > 0) {
    bits += v & 1
    v >>>= 1
  }
  return Math.max(1, bits)
}

export function normalizePlayerItemsAndAbilities(
  rawItems: RawPlayerItemPayload[] | undefined,
): {
  items: MatchPlayerItem[]
  abilityOrder: MatchPlayerAbilityStep[]
} {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { items: [], abilityOrder: [] }
  }

  const items: MatchPlayerItem[] = []
  const abilityOrder: MatchPlayerAbilityStep[] = []

  for (const it of rawItems) {
    const isAbilityRow = it.upgrade_id !== undefined && it.upgrade_id !== 1
    if (isAbilityRow) {
      abilityOrder.push({
        abilityId: it.item_id,
        gameTimeS: it.game_time_s ?? 0,
        level: decodeAbilityLevelFromUpgradeInfo(it.upgrade_info),
      })
      continue
    }

    const soldTimeS = it.sold_time_s ?? 0
    const flags = it.flags ?? 0
    const upgradeInfo = it.upgrade_info ?? 0
    items.push({
      itemId: it.item_id,
      gameTimeS: it.game_time_s ?? 0,
      soldTimeS,
      flags: it.flags,
      imbuedAbilityId: it.imbued_ability_id || undefined,
      upgradeInfo: it.upgrade_info,
      isUpgraded: soldTimeS > 0 && (flags & 1) !== 0,
      isCorrupted: (upgradeInfo & CORRUPTED_UPGRADE_INFO_BIT) !== 0,
    })
  }

  abilityOrder.sort((a, b) => a.gameTimeS - b.gameTimeS || a.level - b.level)
  return { items, abilityOrder }
}

function indexGoldSources(sources: RawGoldSourcePayload[] | undefined): {
  gold: Map<number, number>
  orbs: Map<number, number>
} {
  const gold = new Map<number, number>()
  const orbs = new Map<number, number>()
  if (!Array.isArray(sources))
    return { gold, orbs }
  for (const s of sources) {
    if (typeof s.source !== 'number')
      continue
    if (typeof s.gold === 'number')
      gold.set(s.source, s.gold)
    if (typeof s.gold_orbs === 'number')
      orbs.set(s.source, s.gold_orbs)
  }
  return { gold, orbs }
}

export function normalizePlayerStatSnapshots(
  rawStats: RawPlayerStatPayload[] | undefined,
): MatchPlayerStatSnapshot[] {
  if (!Array.isArray(rawStats) || rawStats.length === 0)
    return []

  return rawStats.map((s) => {
    const { gold: gs, orbs: go } = indexGoldSources(s.gold_sources)
    const hasTopLevelGoldPlayer = typeof s.gold_player === 'number'
    let goldOther = 0
    for (const [srcId, amount] of gs) {
      if (srcId >= 13 && amount > 0)
        goldOther += amount
    }
    return {
      timeStampS: s.time_stamp_s ?? 0,
      netWorth: s.net_worth ?? 0,
      level: s.level ?? 1,
      kills: s.kills ?? 0,
      deaths: s.deaths ?? 0,
      assists: s.assists ?? 0,
      creepKills: s.creep_kills ?? 0,
      neutralKills: s.neutral_kills ?? 0,
      possibleCreeps: s.possible_creeps ?? 0,
      denies: s.denies ?? 0,
      playerDamage: s.player_damage ?? 0,
      playerDamageTaken: s.player_damage_taken ?? 0,
      creepDamage: s.creep_damage ?? 0,
      neutralDamage: s.neutral_damage ?? 0,
      bossDamage: s.boss_damage ?? 0,
      playerHealing: s.player_healing ?? 0,
      selfHealing: s.self_healing ?? 0,
      teammateHealing: s.teammate_healing ?? 0,
      healPrevented: s.heal_prevented ?? 0,
      healLost: s.heal_lost ?? 0,
      damageMitigated: s.damage_mitigated ?? 0,
      damageAbsorbed: s.damage_absorbed ?? 0,
      playerBarriering: s.player_barriering ?? 0,
      maxHealth: s.max_health ?? 0,
      shotsHit: s.shots_hit ?? 0,
      shotsMissed: s.shots_missed ?? 0,
      heroBulletsHit: s.hero_bullets_hit ?? 0,
      heroBulletsHitCrit: s.hero_bullets_hit_crit ?? 0,
      goldLaneCreep: s.gold_lane_creep ?? gs.get(2) ?? 0,
      goldLaneCreepOrbs: s.gold_lane_creep_orbs ?? go.get(2) ?? 0,
      goldNeutralCreep: s.gold_neutral_creep ?? gs.get(3) ?? 0,
      goldNeutralCreepOrbs: s.gold_neutral_creep_orbs ?? go.get(3) ?? 0,
      goldPlayer: s.gold_player ?? gs.get(1) ?? 0,
      goldPlayerOrbs: s.gold_player_orbs ?? go.get(1) ?? 0,
      goldAssists: gs.get(6) ?? 0,
      goldPlayerIncludesAssists: hasTopLevelGoldPlayer,
      goldBoss: s.gold_boss ?? gs.get(4) ?? 0,
      goldBossOrb: s.gold_boss_orb ?? go.get(4) ?? 0,
      goldTreasure: s.gold_treasure ?? gs.get(5) ?? 0,
      goldBreakable: gs.get(12) ?? 0,
      goldDenied: s.gold_denied ?? gs.get(7) ?? 0,
      goldDeathLoss: s.gold_death_loss ?? gs.get(8) ?? 0,
      goldTeamBonus: (gs.get(9) ?? 0) + (gs.get(10) ?? 0) + (gs.get(11) ?? 0),
      goldOther,
    }
  })
}

export function extractPlayerTotals(lastStat: RawPlayerStatPayload | undefined): MatchPlayerTotals {
  return {
    playerDamage: lastStat?.player_damage ?? 0,
    playerDamageTaken: lastStat?.player_damage_taken ?? 0,
    playerHealing: lastStat?.player_healing ?? 0,
    selfHealing: lastStat?.self_healing ?? 0,
    teammateHealing: lastStat?.teammate_healing ?? 0,
    healPrevented: lastStat?.heal_prevented ?? 0,
    healLost: lastStat?.heal_lost,
    damageMitigated: lastStat?.damage_mitigated ?? 0,
    damageAbsorbed: lastStat?.damage_absorbed,
    playerBarriering: lastStat?.player_barriering,
    maxHealth: lastStat?.max_health,
    creepDamage: lastStat?.creep_damage,
    neutralDamage: lastStat?.neutral_damage,
    bossDamage: lastStat?.boss_damage,
    creepKills: lastStat?.creep_kills,
    neutralKills: lastStat?.neutral_kills,
    shotsHit: lastStat?.shots_hit,
    shotsMissed: lastStat?.shots_missed,
    heroBulletsHit: lastStat?.hero_bullets_hit,
    heroBulletsHitCrit: lastStat?.hero_bullets_hit_crit,
    weaponPower: lastStat?.weapon_power ?? 0,
    techPower: lastStat?.tech_power ?? 0,
    bulletKills: lastStat?.bullet_kills ?? 0,
    abilityKills: lastStat?.ability_kills ?? 0,
    meleeKills: lastStat?.melee_kills ?? 0,
  }
}

function toPos3(pos: { x?: number, y?: number, z?: number } | null | undefined): { x: number, y: number, z: number } | null {
  if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number')
    return null
  return { x: pos.x, y: pos.y, z: pos.z ?? 0 }
}

export function normalizePlayerDeaths(
  rawDeaths: RawDeathDetailPayload[] | undefined,
): MatchPlayerDeathDetail[] {
  if (!Array.isArray(rawDeaths) || rawDeaths.length === 0)
    return []
  return rawDeaths.map(d => ({
    gameTimeS: d.game_time_s ?? 0,
    timeToKillS: Number((d.time_to_kill_s ?? 0).toFixed(2)),
    killerSlot: d.killer_player_slot ?? 0,
    deathDurationS: d.death_duration_s ?? 0,
    deathPos: toPos3(d.death_pos),
    killerPos: toPos3(d.killer_pos),
  }))
}

export function normalizePlayerBuffs(
  rawBuffs: RawPowerUpBuffPayload[] | undefined,
): MatchPlayerBuffSummary[] {
  if (!Array.isArray(rawBuffs) || rawBuffs.length === 0)
    return []
  return rawBuffs
    .filter(b => typeof b.type === 'string' && b.type.length > 0)
    .map((b) => {
      const statVals = Array.isArray(b.pickup_stat_values)
        ? b.pickup_stat_values
        : []
      const times = Array.isArray(b.pickup_times_s)
        ? b.pickup_times_s
        : []
      return {
        type: b.type!,
        count: b.value ?? times.length,
        isPermanent: Boolean(b.is_permanent),
        totalStatValue: Number(statVals.reduce((s, v) => s + v, 0).toFixed(2)),
      }
    })
}

function normalizePercentStat(raw: number | undefined): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0)
    return null
  return Number((raw <= 1
    ? raw * 100
    : raw).toFixed(1))
}

export function extractPlayerCustomStats(
  lastStat: RawPlayerStatPayload | undefined,
  statNameById: Map<number, string>,
): MatchPlayerCustomStats | undefined {
  if (!lastStat)
    return undefined

  const byName = new Map<string, number>()
  for (const entry of lastStat.custom_user_stats ?? []) {
    if (entry.id === undefined || entry.value === undefined)
      continue
    const name = statNameById.get(entry.id)
    if (name)
      byName.set(name, entry.value)
  }

  const shotsTotal = (lastStat.shots_hit ?? 0) + (lastStat.shots_missed ?? 0)
  const allShotsAccuracyPct = shotsTotal > 0
    ? Number((((lastStat.shots_hit ?? 0) / shotsTotal) * 100).toFixed(1))
    : null
  const normalizedHeroHitRate = normalizePercentStat(byName.get('Bullet Stats##HeroHitRate'))
  const heroHits = lastStat.hero_bullets_hit ?? 0
  const fallbackHeadshotRate = heroHits > 0
    ? Number((((lastStat.hero_bullets_hit_crit ?? 0) / heroHits) * 100).toFixed(1))
    : null
  const normalizedHeadshotRate = normalizePercentStat(byName.get('Bullet Stats##HeadshotRate'))

  return {
    unspentGoldMinutes: byName.get('Unspent Gold Minutes') ?? 0,
    unspentApMinutes: byName.get('Unspent AP Minutes') ?? 0,
    parrySuccess: byName.get('Parry Success') ?? 0,
    parryMiss: byName.get('Parry Miss') ?? 0,
    heroHitRatePct: normalizedHeroHitRate ?? allShotsAccuracyPct,
    allShotsAccuracyPct,
    headshotRatePct: normalizedHeadshotRate ?? fallbackHeadshotRate,
    falloffNo: byName.get('Enemy Hero Falloff##No Falloff') ?? 0,
    falloffPartial: byName.get('Enemy Hero Falloff##Partial Falloff') ?? 0,
    falloffMax: byName.get('Enemy Hero Falloff##Max Falloff') ?? 0,
    tempPowerUps: byName.get('PowerUp Temp') ?? 0,
    goldPowerUps: byName.get('PowerUp Gold') ?? 0,
    comebackGold: byName.get('Comeback Gold') ?? 0,
  }
}

function scoreShiftAlignment(dropIndices: number[], deathIdxSet: number[], shift: number): number {
  let score = 0
  for (const dIdx of deathIdxSet) {
    let bestDelta = 2
    for (const drop of dropIndices) {
      const delta = Math.abs(drop + shift - dIdx)
      if (delta < bestDelta)
        bestDelta = delta
    }
    if (bestDelta === 0)
      score += 3
    else if (bestDelta === 1)
      score += 1
  }
  return score
}

function findBestPathShift(
  health: number[],
  deathTimesS: number[],
  intervalS: number,
): number {
  if (health.length < 3 || deathTimesS.length === 0 || intervalS <= 0)
    return 0

  const dropIndices: number[] = []
  for (let i = 1; i < health.length; i++) {
    if ((health[i - 1] ?? 0) > 0 && (health[i] ?? 0) === 0)
      dropIndices.push(i)
  }
  if (dropIndices.length === 0)
    return 0

  const deathIdxSet = deathTimesS.map(t => Math.round(t / intervalS))
  let bestShift = 0
  let bestScore = -1

  for (let shift = -15; shift <= 15; shift++) {
    const score = scoreShiftAlignment(dropIndices, deathIdxSet, shift)
    if (score > bestScore || (score === bestScore && Math.abs(shift) < Math.abs(bestShift))) {
      bestScore = score
      bestShift = shift
    }
  }
  return bestScore > 0
    ? bestShift
    : 0
}

function decodeSinglePlayerPath(params: {
  entry: RawMatchPathEntry
  deathTimesS: number[]
  intervalS: number
  stepS: number
  durationS: number
  xMin: number
  xSpan: number
  yMin: number
  ySpan: number
  xRes: number
  yRes: number
  radius: number
}): NormalizedMatchPathPlayer | null {
  const { entry, deathTimesS, intervalS, stepS, durationS, xMin, xSpan, yMin, ySpan, xRes, yRes, radius } = params
  const xArr = entry.x_pos
  const yArr = entry.y_pos
  if (
    typeof entry.player_slot !== 'number'
    || !Array.isArray(xArr)
    || !Array.isArray(yArr)
    || xArr.length === 0
    || yArr.length === 0
  ) {
    return null
  }

  const health = Array.isArray(entry.health)
    ? entry.health
    : []
  const shift = findBestPathShift(health, deathTimesS, intervalS)
  const samples: Array<[number, number, number]> = []
  let lastX = 500
  let lastY = 500

  for (let t = 0; t <= durationS; t += stepS) {
    const rawIdx = Math.round(t / intervalS) - shift
    const idx = clamp(rawIdx, 0, Math.min(xArr.length, yArr.length) - 1)
    const hp = health.length > idx
      ? (health[idx] ?? 1)
      : 1
    const rawX = xArr[idx] ?? 0
    const rawY = yArr[idx] ?? 0
    const isAlive = hp > 0 && (rawX !== 0 || rawY !== 0)

    if (isAlive) {
      const worldX = xMin + (rawX / xRes) * xSpan
      const worldY = yMin + (rawY / yRes) * ySpan
      const projected = projectWorldToMinimapNorm(worldX, worldY, radius)
      lastX = Math.round(projected.xNorm * 1000)
      lastY = Math.round(projected.yNorm * 1000)
    }

    samples.push([
      lastX,
      lastY,
      isAlive ? 1 : 0,
    ])
  }

  return {
    playerSlot: entry.player_slot,
    samples,
  }
}

const MAX_MINIMAP_RADIAL_NORM = 0.455

function projectWorldToMinimapNorm(worldX: number, worldY: number, radius: number): { xNorm: number, yNorm: number } {
  const safeRadius = radius > 0
    ? radius
    : DEFAULT_MAP_RADIUS
  const rawX = (worldX + safeRadius) / (2 * safeRadius)
  const rawY = 1 - (worldY + safeRadius) / (2 * safeRadius)
  const dx = rawX - 0.5
  const dy = rawY - 0.5
  const dist = Math.hypot(dx, dy)
  if (dist > MAX_MINIMAP_RADIAL_NORM && dist > 0) {
    const scale = MAX_MINIMAP_RADIAL_NORM / dist
    return {
      xNorm: 0.5 + dx * scale,
      yNorm: 0.5 + dy * scale,
    }
  }
  return { xNorm: rawX, yNorm: rawY }
}

function resolvePathBounds(raw: RawMatchPathsPayload, radius: number) {
  const positiveOr = (v: number | undefined, fallback: number) =>
    typeof v === 'number' && v > 0
      ? v
      : fallback
  const numOr = (v: number | undefined, fallback: number) =>
    typeof v === 'number'
      ? v
      : fallback

  const xMin = numOr(raw.x_min, -radius)
  const xMax = numOr(raw.x_max, radius)
  const yMin = numOr(raw.y_min, -radius)
  const yMax = numOr(raw.y_max, radius)
  return {
    intervalS: positiveOr(raw.interval_s, 1),
    xRes: positiveOr(raw.x_resolution, 256),
    yRes: positiveOr(raw.y_resolution, 256),
    xMin,
    xSpan: xMax - xMin,
    yMin,
    ySpan: yMax - yMin,
  }
}

/**
 * Decodes Valve `match_info.match_paths` into compact 5-second normalized minimap frames
 * aligned to `death_details` drops.
 */
export function normalizeMatchPaths(
  raw: RawMatchPathsPayload | undefined,
  deathTimesBySlot: Map<number, number[]>,
  durationS: number,
  radius = DEFAULT_MAP_RADIUS,
): NormalizedMatchPaths | undefined {
  if (!raw || !Array.isArray(raw.paths) || raw.paths.length === 0)
    return undefined

  const safeRadius = radius > 0
    ? radius
    : DEFAULT_MAP_RADIUS
  const bounds = resolvePathBounds(raw, safeRadius)
  if (Math.abs(bounds.xSpan) < 100 || Math.abs(bounds.ySpan) < 100)
    return undefined

  const stepS = 5
  const safeDuration = Math.max(stepS, durationS)
  const players: NormalizedMatchPathPlayer[] = []

  for (const entry of raw.paths) {
    const deathTimesS = typeof entry.player_slot === 'number'
      ? (deathTimesBySlot.get(entry.player_slot) ?? [])
      : []
    const decoded = decodeSinglePlayerPath({
      entry,
      deathTimesS,
      stepS,
      durationS: safeDuration,
      radius: safeRadius,
      ...bounds,
    })
    if (decoded)
      players.push(decoded)
  }

  return players.length > 0
    ? { stepS, players }
    : undefined
}
