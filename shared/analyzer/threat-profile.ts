import type {
  CatalogItem,
  DamageMatrixSourceEntry,
  DamageSplitBreakdown,
  DeadlockCatalog,
  MatchContextSignals,
  MatchPlayer,
  NormalizedMatch,
  ThreatDamageSource,
  ThreatProfile,
  ThreatSeverity,
} from '../types/deadlock'
import {
  FALLBACK_HERO_BASE_HP,
  FALLBACK_HERO_HP_PER_LEVEL,
  FOUNTAIN_REGEN_SOURCE,
  HARD_CC_NAMES,
  SOFT_CC_NAMES,
} from '../constants/analysis-thresholds'
import { clamp, computeMedian } from '../utils/math'
import { computeEffectiveLaneMap } from './coaching-laning'
import {
  combineAntiHealStack,
  combineMultiplicativeResists,
  computeEffectiveHp,
} from './item-stats'
import {
  getItemTags,
  isHighMobilityOrChannelHero,
  isHighSustainHero,
} from './item-tags'

const SUMMARY_BUCKETS: Record<string, 'bullet' | 'spirit' | 'melee'> = {
  Bullet: 'bullet',
  Ability: 'spirit',
  Melee: 'melee',
}

const IGNORED_SPECIFIC_SOURCES = new Set([
  'UnknownAbility',
  'Misc',
  'Bullet',
  'Ability',
  'Melee',
])

const IGNORED_REGEN_SOURCES = new Set([
  FOUNTAIN_REGEN_SOURCE,
  'base_stat_regen',
])

interface DamageTriple {
  bullet: number
  spirit: number
  melee: number
}

interface SpecificSourceAccum {
  dealerSlot: number
  sourceName: string
  damage: number
  lethalDamage: number
}

interface SlotSets {
  targetSlot: number
  enemySlots: Set<number>
  laneEnemySlots: Set<number>
  allySlots: Set<number>
  teamSlots: Set<number>
}

interface MatrixAggregate {
  inPost: DamageTriple
  inMitigated: DamageTriple
  inLethal: DamageTriple
  phaseLane: DamageTriple
  phaseMid: DamageTriple
  phaseLate: DamageTriple
  hasPhaseData: boolean
  outDmg: DamageTriple
  outByEnemySlot: Map<number, number>
  laneIn: DamageTriple
  laneHardCcMs: number
  allyOut: DamageTriple
  incomingByTeamSlot: Map<number, number>
  enemyDirectHealing: number
  enemyCombatRegen: number
  enemyHealPrevented: number
  hardCcMs: number
  slowCcMs: number
  ccByLabel: Map<string, number>
  specificSources: Map<string, SpecificSourceAccum>
}

function zeroTriple(): DamageTriple {
  return { bullet: 0, spirit: 0, melee: 0 }
}

function tripleTotal(t: DamageTriple): number {
  return t.bullet + t.spirit + t.melee
}

function toBreakdown(t: DamageTriple): DamageSplitBreakdown {
  const total = Math.max(0, t.bullet + t.spirit + t.melee)
  if (total <= 0) {
    return {
      bullet: 0,
      spirit: 0,
      melee: 0,
      total: 0,
      bulletPct: 0,
      spiritPct: 0,
      meleePct: 0,
    }
  }
  const bulletPct = Math.round((t.bullet / total) * 100)
  const spiritPct = Math.min(100 - bulletPct, Math.round((t.spirit / total) * 100))
  const meleePct = Math.max(0, 100 - bulletPct - spiritPct)
  return {
    bullet: Math.round(t.bullet),
    spirit: Math.round(t.spirit),
    melee: Math.round(t.melee),
    total: Math.round(total),
    bulletPct,
    spiritPct,
    meleePct,
  }
}

function classifySeverity(value: number, mediumThreshold: number, highThreshold: number): ThreatSeverity {
  if (value >= highThreshold)
    return 'high'
  if (value >= mediumThreshold)
    return 'medium'
  return 'low'
}

export function getFinalOwnedItemIds(player: MatchPlayer): number[] {
  return player.items
    .filter(entry => entry.soldTimeS === 0)
    .map(entry => entry.itemId)
}

function classifyDamageSourceType(sourceName: string): 'bullet' | 'spirit' | 'melee' {
  if (/melee|uppercut/i.test(sourceName))
    return 'melee'
  if (/^citadel_weapon_|_weapon_|bullet/i.test(sourceName))
    return 'bullet'
  return 'spirit'
}

function resolveSourceLabel(
  sourceName: string,
  catalog: DeadlockCatalog,
  itemByClass: Map<string, CatalogItem>,
): string {
  const ability = catalog.abilitiesByClass?.[sourceName]
  if (ability?.name)
    return ability.name
  const item = itemByClass.get(sourceName)
  if (item?.name)
    return item.name
  if (/^citadel_weapon_.*_crit$/i.test(sourceName))
    return 'Критические выстрелы'
  if (/^citadel_weapon_/i.test(sourceName))
    return 'Основное оружие'
  if (/melee/i.test(sourceName))
    return 'Ближний бой'
  return sourceName
    .replace(/^(?:citadel_)?(?:ability|upgrade)_/i, '')
    .replace(/_/g, ' ')
    .trim()
}

function recordSpecificSource(
  map: Map<string, SpecificSourceAccum>,
  dealerSlot: number,
  sourceName: string,
  deltaDamage: number,
  deltaLethal: number,
): void {
  const key = `${dealerSlot}:${sourceName}`
  const existing = map.get(key)
  if (existing) {
    existing.damage += deltaDamage
    existing.lethalDamage += deltaLethal
    return
  }
  map.set(key, {
    dealerSlot,
    sourceName,
    damage: deltaDamage,
    lethalDamage: deltaLethal,
  })
}

function addPhaseContribution(
  agg: MatrixAggregate,
  bucket: 'bullet' | 'spirit' | 'melee',
  tp: DamageMatrixSourceEntry,
): void {
  if (tp.laneValue === undefined)
    return
  agg.hasPhaseData = true
  agg.phaseLane[bucket] += tp.laneValue
  agg.phaseMid[bucket] += tp.midValue ?? 0
  agg.phaseLate[bucket] += tp.lateValue ?? 0
}

function processEnemySummaryDamage(
  agg: MatrixAggregate,
  bucket: 'bullet' | 'spirit' | 'melee',
  dealerSlot: number,
  targets: DamageMatrixSourceEntry[],
  slots: SlotSets,
): void {
  const isLane = slots.laneEnemySlots.has(dealerSlot)
  for (const tp of targets) {
    if (slots.teamSlots.has(tp.targetSlot)) {
      agg.incomingByTeamSlot.set(
        tp.targetSlot,
        (agg.incomingByTeamSlot.get(tp.targetSlot) ?? 0) + tp.finalValue,
      )
    }
    if (tp.targetSlot !== slots.targetSlot)
      continue
    agg.inPost[bucket] += tp.finalValue
    addPhaseContribution(agg, bucket, tp)
    if (isLane)
      agg.laneIn[bucket] += tp.laneValue ?? tp.finalValue
  }
}

function processOutgoingSummaryDamage(
  agg: MatrixAggregate,
  bucket: 'bullet' | 'spirit' | 'melee',
  dealerSlot: number,
  targets: DamageMatrixSourceEntry[],
  slots: SlotSets,
): void {
  const isSelf = dealerSlot === slots.targetSlot
  for (const tp of targets) {
    if (!slots.enemySlots.has(tp.targetSlot))
      continue
    if (isSelf) {
      agg.outDmg[bucket] += tp.finalValue
      agg.outByEnemySlot.set(
        tp.targetSlot,
        (agg.outByEnemySlot.get(tp.targetSlot) ?? 0) + tp.finalValue,
      )
    }
    else {
      agg.allyOut[bucket] += tp.finalValue
    }
  }
}

function processMitigatedSummaryDamage(
  agg: MatrixAggregate,
  bucket: 'bullet' | 'spirit' | 'melee',
  dealerSlot: number,
  targets: DamageMatrixSourceEntry[],
  slots: SlotSets,
): void {
  const isLane = slots.laneEnemySlots.has(dealerSlot)
  for (const tp of targets) {
    if (slots.teamSlots.has(tp.targetSlot)) {
      agg.incomingByTeamSlot.set(
        tp.targetSlot,
        (agg.incomingByTeamSlot.get(tp.targetSlot) ?? 0) + tp.finalValue,
      )
    }
    if (tp.targetSlot !== slots.targetSlot)
      continue
    agg.inMitigated[bucket] += tp.finalValue
    addPhaseContribution(agg, bucket, tp)
    if (isLane)
      agg.laneIn[bucket] += tp.laneValue ?? tp.finalValue
  }
}

function processSpecificOrLethalDamage(
  agg: MatrixAggregate,
  statType: number,
  sourceName: string,
  dealerSlot: number,
  targets: DamageMatrixSourceEntry[],
  targetSlot: number,
): void {
  if (statType === 0 && !IGNORED_SPECIFIC_SOURCES.has(sourceName)) {
    for (const tp of targets) {
      if (tp.targetSlot === targetSlot) {
        recordSpecificSource(agg.specificSources, dealerSlot, sourceName, tp.finalValue, 0)
      }
    }
    return
  }

  if (statType === 4) {
    if (SUMMARY_BUCKETS[sourceName] || IGNORED_SPECIFIC_SOURCES.has(sourceName))
      return
    const type = classifyDamageSourceType(sourceName)
    for (const tp of targets) {
      if (tp.targetSlot !== targetSlot)
        continue
      agg.inLethal[type] += tp.finalValue
      recordSpecificSource(agg.specificSources, dealerSlot, sourceName, 0, tp.finalValue)
    }
  }
}

function processDamageStatRow(
  agg: MatrixAggregate,
  statType: number,
  sourceName: string,
  dealerSlot: number,
  targets: DamageMatrixSourceEntry[],
  slots: SlotSets,
): void {
  const bucket = SUMMARY_BUCKETS[sourceName]
  const dealerIsEnemy = slots.enemySlots.has(dealerSlot)

  if (statType === 0 && bucket) {
    if (dealerIsEnemy) {
      processEnemySummaryDamage(agg, bucket, dealerSlot, targets, slots)
    }
    else if (dealerSlot === slots.targetSlot || slots.allySlots.has(dealerSlot)) {
      processOutgoingSummaryDamage(agg, bucket, dealerSlot, targets, slots)
    }
    return
  }

  if (statType === 3 && bucket) {
    if (dealerIsEnemy) {
      processMitigatedSummaryDamage(agg, bucket, dealerSlot, targets, slots)
    }
    else if (dealerSlot === slots.targetSlot || slots.allySlots.has(dealerSlot)) {
      // Include mitigated outgoing damage (pre-mitigation) so armored enemies are never underweighted
      processOutgoingSummaryDamage(agg, bucket, dealerSlot, targets, slots)
    }
    return
  }

  if (dealerIsEnemy) {
    processSpecificOrLethalDamage(agg, statType, sourceName, dealerSlot, targets, slots.targetSlot)
  }
}

function sumTargetsInSet(targets: DamageMatrixSourceEntry[], allowedSlots: Set<number>): number {
  let sum = 0
  for (const tp of targets) {
    if (allowedSlots.has(tp.targetSlot))
      sum += tp.finalValue
  }
  return sum
}

function processCcRow(
  agg: MatrixAggregate,
  sourceName: string,
  dealerSlot: number,
  targets: DamageMatrixSourceEntry[],
  slots: SlotSets,
): void {
  const hardLabel = HARD_CC_NAMES[sourceName]
  const softLabel = SOFT_CC_NAMES[sourceName]
  if (!hardLabel && !softLabel)
    return

  const isLane = slots.laneEnemySlots.has(dealerSlot)
  for (const tp of targets) {
    if (tp.targetSlot !== slots.targetSlot)
      continue
    const label = hardLabel ?? softLabel!
    agg.ccByLabel.set(label, (agg.ccByLabel.get(label) ?? 0) + tp.finalValue)
    if (hardLabel) {
      agg.hardCcMs += tp.finalValue
      if (isLane)
        agg.laneHardCcMs += tp.laneValue ?? tp.finalValue
    }
    else {
      agg.slowCcMs += tp.finalValue
    }
  }
}

function processUtilityStatRow(
  agg: MatrixAggregate,
  statType: number,
  sourceName: string,
  dealerSlot: number,
  targets: DamageMatrixSourceEntry[],
  slots: SlotSets,
): void {
  if (statType === 1 && slots.enemySlots.has(dealerSlot)) {
    agg.enemyDirectHealing += sumTargetsInSet(targets, slots.enemySlots)
    return
  }
  if (statType === 2 && slots.teamSlots.has(dealerSlot)) {
    agg.enemyHealPrevented += sumTargetsInSet(targets, slots.enemySlots)
    return
  }
  if (statType === 5 && !IGNORED_REGEN_SOURCES.has(sourceName)) {
    agg.enemyCombatRegen += sumTargetsInSet(targets, slots.enemySlots)
    return
  }
  if (statType === 6 && slots.enemySlots.has(dealerSlot)) {
    processCcRow(agg, sourceName, dealerSlot, targets, slots)
  }
}

function aggregateMatrixMetrics(match: NormalizedMatch, slots: SlotSets): MatrixAggregate {
  const agg: MatrixAggregate = {
    inPost: zeroTriple(),
    inMitigated: zeroTriple(),
    inLethal: zeroTriple(),
    phaseLane: zeroTriple(),
    phaseMid: zeroTriple(),
    phaseLate: zeroTriple(),
    hasPhaseData: false,
    outDmg: zeroTriple(),
    outByEnemySlot: new Map(),
    laneIn: zeroTriple(),
    laneHardCcMs: 0,
    allyOut: zeroTriple(),
    incomingByTeamSlot: new Map(),
    enemyDirectHealing: 0,
    enemyCombatRegen: 0,
    enemyHealPrevented: 0,
    hardCcMs: 0,
    slowCcMs: 0,
    ccByLabel: new Map(),
    specificSources: new Map(),
  }

  for (const dealer of match.damageMatrix) {
    for (const src of dealer.sources) {
      if (src.statType === 0 || src.statType === 3 || src.statType === 4) {
        processDamageStatRow(agg, src.statType, src.sourceName, dealer.dealerSlot, src.targets, slots)
      }
      else {
        processUtilityStatRow(agg, src.statType, src.sourceName, dealer.dealerSlot, src.targets, slots)
      }
    }
  }

  return agg
}

function estimateFallbackDamage(
  agg: MatrixAggregate,
  targetPlayer: MatchPlayer,
  enemies: MatchPlayer[],
  allies: MatchPlayer[],
): boolean {
  const hasMatrixIncoming = tripleTotal(agg.inPost) > 0
  if (!hasMatrixIncoming) {
    const enemyWeaponPower = enemies.reduce((sum, e) => sum + Math.max(10, e.totals.weaponPower), 0)
    const enemyTechPower = enemies.reduce((sum, e) => sum + Math.max(10, e.totals.techPower), 0)
    const baseTaken = Math.max(1000, targetPlayer.totals.playerDamageTaken)
    const ratioSum = Math.max(1, enemyWeaponPower + enemyTechPower)
    agg.inPost.bullet = Math.round(baseTaken * (enemyWeaponPower / ratioSum) * 0.92)
    agg.inPost.spirit = Math.round(baseTaken * (enemyTechPower / ratioSum) * 0.92)
    agg.inPost.melee = Math.max(0, baseTaken - agg.inPost.bullet - agg.inPost.spirit)
  }

  if (tripleTotal(agg.outDmg) === 0) {
    agg.outDmg.bullet = Math.max(0, targetPlayer.totals.weaponPower * 100 + targetPlayer.totals.bulletKills * 1000)
    agg.outDmg.spirit = Math.max(0, targetPlayer.totals.techPower * 100 + targetPlayer.totals.abilityKills * 1000)
    agg.outDmg.melee = Math.max(0, targetPlayer.totals.meleeKills * 800)
  }

  if (tripleTotal(agg.allyOut) === 0 && allies.length > 0) {
    for (const a of allies) {
      agg.allyOut.bullet += Math.max(0, a.totals.weaponPower * 100 + a.totals.bulletKills * 1000)
      agg.allyOut.spirit += Math.max(0, a.totals.techPower * 100 + a.totals.abilityKills * 1000)
      agg.allyOut.melee += Math.max(0, a.totals.meleeKills * 800)
    }
  }

  return hasMatrixIncoming
}

interface EnemyInspectionEntry {
  sustainItems: number
  bulletResistItems: number
  spiritResistItems: number
  isMobilityThreat: boolean
  isSustainHero: boolean
  effectiveBulletResistPct: number
  effectiveSpiritResistPct: number
}

function resolveItemResistPct(item: CatalogItem, tags: string[], kind: 'bullet' | 'spirit'): number {
  if (item.stats) {
    return kind === 'bullet'
      ? item.stats.bulletResist
      : item.stats.spiritResist
  }
  const tag = kind === 'bullet'
    ? 'bullet_defense'
    : 'spirit_defense'
  return tags.includes(tag)
    ? 25
    : 0
}

function inspectSingleEnemy(enemy: MatchPlayer, catalog: DeadlockCatalog): EnemyInspectionEntry {
  const hero = catalog.heroes[enemy.heroId]
  const bResists: number[] = [hero?.kit?.baseBulletResist ?? 0]
  const sResists: number[] = [hero?.kit?.baseSpiritResist ?? 0]
  let sustainItems = 0
  let bulletResistItems = 0
  let spiritResistItems = 0

  for (const itemId of new Set(getFinalOwnedItemIds(enemy))) {
    const item = catalog.items[itemId]
    if (!item)
      continue
    const tags = getItemTags(item)
    if (tags.includes('sustain_source'))
      sustainItems += 1
    if (tags.includes('bullet_defense'))
      bulletResistItems += 1
    if (tags.includes('spirit_defense'))
      spiritResistItems += 1

    const bVal = resolveItemResistPct(item, tags, 'bullet')
    const sVal = resolveItemResistPct(item, tags, 'spirit')
    if (bVal > 0)
      bResists.push(bVal)
    if (sVal > 0)
      sResists.push(sVal)
  }

  return {
    sustainItems,
    bulletResistItems,
    spiritResistItems,
    isMobilityThreat: isHighMobilityOrChannelHero(hero),
    isSustainHero: isHighSustainHero(hero),
    effectiveBulletResistPct: combineMultiplicativeResists(bResists),
    effectiveSpiritResistPct: combineMultiplicativeResists(sResists),
  }
}

interface RosterSummary {
  enemySustainItemCount: number
  enemyBulletResistItems: number
  enemySpiritResistItems: number
  enemyMobilityThreats: number
  enemySustainHeroes: number
  laneHasHighSustain: boolean
  avgBulletResistPct: number
  avgSpiritResistPct: number
  weightedBulletResistPct: number
  weightedSpiritResistPct: number
}

function inspectEnemyRoster(
  enemies: MatchPlayer[],
  laneEnemySlots: Set<number>,
  outByEnemySlot: Map<number, number>,
  catalog: DeadlockCatalog,
): RosterSummary {
  let enemySustainItemCount = 0
  let enemyBulletResistItems = 0
  let enemySpiritResistItems = 0
  let enemyMobilityThreats = 0
  let enemySustainHeroes = 0
  let laneHasHighSustain = false
  let sumBulletResist = 0
  let sumSpiritResist = 0
  let weightedBulletSum = 0
  let weightedSpiritSum = 0
  let totalWeight = 0

  for (const enemy of enemies) {
    const info = inspectSingleEnemy(enemy, catalog)
    const isLane = laneEnemySlots.has(enemy.playerSlot)
    enemySustainItemCount += info.sustainItems
    enemyBulletResistItems += info.bulletResistItems
    enemySpiritResistItems += info.spiritResistItems
    if (info.isMobilityThreat)
      enemyMobilityThreats += 1
    if (info.isSustainHero)
      enemySustainHeroes += 1
    if (isLane && (info.isSustainHero || info.sustainItems > 0))
      laneHasHighSustain = true

    sumBulletResist += info.effectiveBulletResistPct
    sumSpiritResist += info.effectiveSpiritResistPct
    const weight = Math.max(100, outByEnemySlot.get(enemy.playerSlot) ?? 0)
    weightedBulletSum += info.effectiveBulletResistPct * weight
    weightedSpiritSum += info.effectiveSpiritResistPct * weight
    totalWeight += weight
  }

  const enemyCount = Math.max(1, enemies.length)
  return {
    enemySustainItemCount,
    enemyBulletResistItems,
    enemySpiritResistItems,
    enemyMobilityThreats,
    enemySustainHeroes,
    laneHasHighSustain,
    avgBulletResistPct: Number((sumBulletResist / enemyCount).toFixed(1)),
    avgSpiritResistPct: Number((sumSpiritResist / enemyCount).toFixed(1)),
    weightedBulletResistPct: totalWeight > 0
      ? Number((weightedBulletSum / totalWeight).toFixed(1))
      : 0,
    weightedSpiritResistPct: totalWeight > 0
      ? Number((weightedSpiritSum / totalWeight).toFixed(1))
      : 0,
  }
}

function resolveItemAntiHealPct(item: CatalogItem | undefined): number {
  if (!item)
    return 0
  if (item.stats) {
    return item.stats.antiHealPct >= 15
      ? item.stats.antiHealPct
      : 0
  }
  return getItemTags(item).includes('anti_heal')
    ? 40
    : 0
}

function inspectAllyAntiHeal(
  allies: MatchPlayer[],
  catalog: DeadlockCatalog,
): { count: number, coveragePct: number } {
  const antiHealPcts: number[] = []
  // Identical anti-heal item debuffs do not stack across teammates in Deadlock
  const seenItemIds = new Set<number>()
  let count = 0

  for (const ally of allies) {
    for (const itemId of new Set(getFinalOwnedItemIds(ally))) {
      const pct = resolveItemAntiHealPct(catalog.items[itemId])
      if (pct <= 0)
        continue
      count += 1
      if (!seenItemIds.has(itemId)) {
        seenItemIds.add(itemId)
        antiHealPcts.push(pct)
      }
    }
  }

  return {
    count,
    coveragePct: combineAntiHealStack(antiHealPcts),
  }
}

function computePlayerCombatEhp(
  targetPlayer: MatchPlayer,
  catalog: DeadlockCatalog,
  incomingSplit: { bulletPct: number, spiritPct: number, meleePct: number },
): NonNullable<ThreatProfile['playerCombatEhp']> {
  const hero = catalog.heroes[targetPlayer.heroId]
  const bResists: number[] = [hero?.kit?.baseBulletResist ?? 0]
  const sResists: number[] = [hero?.kit?.baseSpiritResist ?? 0]
  const mResists: number[] = []
  let bonusHealth = 0
  let barrier = 0

  for (const itemId of new Set(getFinalOwnedItemIds(targetPlayer))) {
    const item = catalog.items[itemId]
    if (!item?.stats)
      continue
    if (item.stats.bulletResist !== 0)
      bResists.push(item.stats.bulletResist)
    if (item.stats.spiritResist !== 0)
      sResists.push(item.stats.spiritResist)
    if (item.stats.meleeResist !== 0)
      mResists.push(item.stats.meleeResist)
    bonusHealth += item.stats.bonusHealth
    barrier += item.stats.combatBarrier
  }

  const maxHealth = targetPlayer.totals.maxHealth && targetPlayer.totals.maxHealth > 0
    ? targetPlayer.totals.maxHealth
    : Math.round((hero?.kit?.baseMaxHealth ?? FALLBACK_HERO_BASE_HP) + bonusHealth + targetPlayer.level * FALLBACK_HERO_HP_PER_LEVEL)
  const bulletResistPct = combineMultiplicativeResists(bResists)
  const spiritResistPct = combineMultiplicativeResists(sResists)
  const meleeResistPct = combineMultiplicativeResists(mResists)

  const bulletEhp = computeEffectiveHp({
    maxHealth,
    bulletResistPct,
    spiritResistPct,
    meleeResistPct,
    barrier,
    weights: { bullet: 1, spirit: 0, melee: 0 },
  })
  const spiritEhp = computeEffectiveHp({
    maxHealth,
    bulletResistPct,
    spiritResistPct,
    meleeResistPct,
    barrier,
    weights: { bullet: 0, spirit: 1, melee: 0 },
  })
  const weightedEhp = computeEffectiveHp({
    maxHealth,
    bulletResistPct,
    spiritResistPct,
    meleeResistPct,
    barrier,
    weights: {
      bullet: incomingSplit.bulletPct / 100,
      spirit: incomingSplit.spiritPct / 100,
      melee: incomingSplit.meleePct / 100,
    },
  })

  return {
    maxHealth,
    bulletResistPct,
    spiritResistPct,
    meleeResistPct,
    barrier,
    bulletEhp,
    spiritEhp,
    weightedEhp,
  }
}

function resolveArchetypeFromSouls(
  actualSouls: Record<'weapon' | 'vitality' | 'spirit', number>,
  total: number,
  dominantType: 'bullet' | 'spirit' | 'hybrid',
): MatchContextSignals['playerArchetype'] {
  const wShare = actualSouls.weapon / total
  const vShare = actualSouls.vitality / total
  const sShare = actualSouls.spirit / total
  if (vShare >= 0.44)
    return 'vitality'
  if (sShare >= 0.45 && (sShare > wShare || (sShare === wShare && dominantType === 'spirit')))
    return 'spirit'
  if (wShare >= 0.45 && (wShare > sShare || (wShare === sShare && dominantType === 'bullet')))
    return 'weapon'
  if (dominantType === 'spirit' && sShare >= wShare * 0.85)
    return 'spirit'
  if (dominantType === 'bullet' && wShare >= sShare * 0.85)
    return 'weapon'
  return 'hybrid'
}

function detectPlayerArchetype(
  targetPlayer: MatchPlayer,
  catalog: DeadlockCatalog,
  dominantType: 'bullet' | 'spirit' | 'hybrid',
): MatchContextSignals['playerArchetype'] {
  const actualSouls = { weapon: 0, vitality: 0, spirit: 0 }
  for (const itemId of new Set(getFinalOwnedItemIds(targetPlayer))) {
    const item = catalog.items[itemId]
    if (!item || !item.shopable)
      continue
    actualSouls[item.slotType] += item.cost
  }
  const actualSoulsTotal = actualSouls.weapon + actualSouls.vitality + actualSouls.spirit
  if (actualSoulsTotal > 0)
    return resolveArchetypeFromSouls(actualSouls, actualSoulsTotal, dominantType)
  if (dominantType === 'bullet')
    return 'weapon'
  if (dominantType === 'spirit')
    return 'spirit'
  return 'hybrid'
}

function buildTopDamageSources(
  specificSources: Map<string, SpecificSourceAccum>,
  match: NormalizedMatch,
  catalog: DeadlockCatalog,
): ThreatDamageSource[] {
  if (specificSources.size === 0)
    return []
  const playerBySlot = new Map(match.players.map(p => [p.playerSlot, p]))
  const itemByClass = new Map(Object.values(catalog.items).map(it => [it.className, it]))

  return [
    ...specificSources.values(),
  ]
    .filter(s => s.damage + s.lethalDamage > 0)
    .sort((a, b) => (b.damage + b.lethalDamage * 1.5) - (a.damage + a.lethalDamage * 1.5))
    .slice(0, 5)
    .map((s) => {
      const dealer = playerBySlot.get(s.dealerSlot)
      const hero = dealer
        ? catalog.heroes[dealer.heroId]
        : undefined
      return {
        sourceName: s.sourceName,
        label: resolveSourceLabel(s.sourceName, catalog, itemByClass),
        dealerSlot: s.dealerSlot,
        heroId: dealer?.heroId ?? null,
        heroName: hero?.name ?? dealer?.personaName ?? `Слот #${s.dealerSlot}`,
        damageType: classifyDamageSourceType(s.sourceName),
        damage: Math.round(s.damage),
        lethalDamage: Math.round(s.lethalDamage),
      }
    })
}

function buildBlendedIncomingShares(
  preMit: DamageSplitBreakdown,
  lethal: DamageSplitBreakdown | undefined,
): { bulletPct: number, spiritPct: number, meleePct: number } {
  if (!lethal || lethal.total < 500) {
    return {
      bulletPct: preMit.bulletPct,
      spiritPct: preMit.spiritPct,
      meleePct: preMit.meleePct,
    }
  }
  const bulletPct = Math.round(preMit.bulletPct * 0.55 + lethal.bulletPct * 0.45)
  const spiritPct = Math.min(100 - bulletPct, Math.round(preMit.spiritPct * 0.55 + lethal.spiritPct * 0.45))
  const meleePct = Math.max(0, 100 - bulletPct - spiritPct)
  return { bulletPct, spiritPct, meleePct }
}

function computeFocusPressure(
  agg: MatrixAggregate,
  targetPlayer: MatchPlayer,
  teamPlayers: MatchPlayer[],
): number {
  let playerTaken: number
  let teamAvgTaken: number
  if (agg.incomingByTeamSlot.size > 0) {
    playerTaken = agg.incomingByTeamSlot.get(targetPlayer.playerSlot) ?? 0
    const teamSum = [
      ...agg.incomingByTeamSlot.values(),
    ].reduce((s, v) => s + v, 0)
    teamAvgTaken = teamSum / Math.max(1, teamPlayers.length)
  }
  else {
    playerTaken = targetPlayer.totals.playerDamageTaken
    const teamSum = teamPlayers.reduce((s, p) => s + p.totals.playerDamageTaken, 0)
    teamAvgTaken = teamSum / Math.max(1, teamPlayers.length)
  }
  return teamAvgTaken > 0
    ? Number(Math.max(0.5, Math.min(2.5, playerTaken / teamAvgTaken)).toFixed(2))
    : 1
}

function computeEnemyHealingSummary(
  agg: MatrixAggregate,
  enemies: MatchPlayer[],
  teamPlayers: MatchPlayer[],
  allyAntiHeal: { count: number, coveragePct: number },
  durationMin: number,
): {
  total: number
  perMin: number
  details: NonNullable<ThreatProfile['enemyHealingDetails']>
} {
  const enemyStatsHealing = enemies.reduce(
    (sum, e) => sum + Math.max(e.totals.playerHealing, e.totals.selfHealing + e.totals.teammateHealing),
    0,
  )
  const directHealing = agg.enemyDirectHealing > 0
    ? agg.enemyDirectHealing
    : enemyStatsHealing
  const healPrevented = agg.enemyHealPrevented > 0
    ? agg.enemyHealPrevented
    : teamPlayers.reduce((sum, p) => sum + p.totals.healPrevented, 0)
  const combatRegen = agg.enemyCombatRegen
  const totalEffectiveSustain = directHealing + combatRegen + healPrevented
  const totalEnemyDamageTaken = enemies.reduce((sum, e) => sum + e.totals.playerDamageTaken, 0)
  const sustainToDamageRatioPct = totalEnemyDamageTaken > 0
    ? Number(((totalEffectiveSustain / totalEnemyDamageTaken) * 100).toFixed(1))
    : 0

  return {
    total: Math.round(totalEffectiveSustain),
    perMin: Math.round(totalEffectiveSustain / durationMin),
    details: {
      directHealing: Math.round(directHealing),
      combatRegen: Math.round(combatRegen),
      healPrevented: Math.round(healPrevented),
      totalEffectiveSustain: Math.round(totalEffectiveSustain),
      sustainToDamageRatioPct,
      allyAntiHealItemCount: allyAntiHeal.count,
      allyAntiHealCoveragePct: allyAntiHeal.coveragePct,
    },
  }
}

function resolveLaneThreatBreakdown(
  agg: MatrixAggregate,
  laneEnemies: MatchPlayer[],
  fallbackShares: { bulletPct: number, spiritPct: number, meleePct: number },
): { bulletPct: number, spiritPct: number, meleePct: number } {
  if (laneEnemies.length === 0)
    return fallbackShares
  if (tripleTotal(agg.laneIn) > 0)
    return toBreakdown(agg.laneIn)

  const lw = laneEnemies.reduce((sum, e) => sum + Math.max(10, e.totals.weaponPower), 0)
  const lt = laneEnemies.reduce((sum, e) => sum + Math.max(10, e.totals.techPower), 0)
  const lSum = Math.max(1, lw + lt)
  const bullet = Math.round((lw / lSum) * 92)
  const spirit = Math.round((lt / lSum) * 92)
  return toBreakdown({
    bullet,
    spirit,
    melee: Math.max(0, 100 - bullet - spirit),
  })
}

function computeSeverities(params: {
  blendedShares: { bulletPct: number, spiritPct: number }
  dominantType: 'bullet' | 'spirit' | 'hybrid'
  healingPerMin: number
  sustainToDamageRatioPct: number
  roster: RosterSummary
  hardCcSec: number
  slowCcSec: number
  durationMin: number
}): ThreatProfile['severities'] {
  const {
    blendedShares,
    dominantType,
    healingPerMin,
    sustainToDamageRatioPct,
    roster,
    hardCcSec,
    slowCcSec,
    durationMin,
  } = params

  const sustainRatioBoost = sustainToDamageRatioPct >= 30 && healingPerMin >= 900
    ? clamp((sustainToDamageRatioPct - 25) * 45, 0, 1800)
    : 0
  const healScore
    = healingPerMin
      + roster.enemySustainItemCount * 350
      + roster.enemySustainHeroes * 550
      + sustainRatioBoost

  const weightedCcPerMin = (hardCcSec + slowCcSec * 0.25) / durationMin
  const relevantEnemyArmor = dominantType === 'bullet'
    ? roster.enemyBulletResistItems
    : dominantType === 'spirit'
      ? roster.enemySpiritResistItems
      : Math.max(roster.enemyBulletResistItems, roster.enemySpiritResistItems)
  const relevantResistPct = dominantType === 'bullet'
    ? roster.weightedBulletResistPct
    : dominantType === 'spirit'
      ? roster.weightedSpiritResistPct
      : Math.max(roster.weightedBulletResistPct, roster.weightedSpiritResistPct)

  const armorShredNeed: ThreatSeverity
    = relevantEnemyArmor >= 5 || relevantResistPct >= 34
      ? 'high'
      : relevantEnemyArmor >= 3 || relevantResistPct >= 22
        ? 'medium'
        : 'low'

  return {
    spiritThreat: classifySeverity(blendedShares.spiritPct, 42, 54),
    bulletThreat: classifySeverity(blendedShares.bulletPct, 42, 54),
    healThreat: classifySeverity(healScore, 2400, 4200),
    ccThreat: classifySeverity(weightedCcPerMin, 0.53, 1.0),
    mobilityThreat: classifySeverity(roster.enemyMobilityThreats, 2, 3),
    armorShredNeed,
  }
}

function resolveDominantOutgoing(outDmg: DamageTriple): ThreatProfile['outgoingDamage']['dominantType'] {
  const outTotal = Math.max(1, tripleTotal(outDmg))
  if (outDmg.bullet / outTotal >= 0.58)
    return 'bullet'
  if (outDmg.spirit / outTotal >= 0.58)
    return 'spirit'
  return 'hybrid'
}

function resolveAllySkewedType(
  allyCount: number,
  allyBreakdown: DamageSplitBreakdown,
): MatchContextSignals['allyDamageSplit']['skewedType'] {
  if (allyCount === 0)
    return 'balanced'
  if (allyBreakdown.bulletPct >= 62)
    return 'bullet'
  if (allyBreakdown.spiritPct >= 62)
    return 'spirit'
  return 'balanced'
}

function resolveEconomyState(netWorthDiffPct: number): MatchContextSignals['economyState'] {
  if (netWorthDiffPct >= 12)
    return 'ahead'
  if (netWorthDiffPct <= -12)
    return 'behind'
  return 'even'
}

/**
 * Extracts a match-specific threat profile and contextual signals for the selected player
 * using pre-mitigation + lethal damage, phase-sliced lane pressure, endogeneity-free healing,
 * duration-normalized CC, real multiplicative resists, and player combat EHP.
 */
export function buildThreatProfile(
  match: NormalizedMatch,
  targetPlayer: MatchPlayer,
  catalog: DeadlockCatalog,
): ThreatProfile {
  const enemies = match.players.filter(p => p.team !== targetPlayer.team)
  const allies = match.players.filter(
    p => p.team === targetPlayer.team && p.accountId !== targetPlayer.accountId,
  )
  const teamPlayers = match.players.filter(p => p.team === targetPlayer.team)
  const effectiveLaneByAccount = computeEffectiveLaneMap(match)
  const targetEffectiveLane = effectiveLaneByAccount.get(targetPlayer.accountId) ?? targetPlayer.assignedLane
  const laneEnemies = targetEffectiveLane > 0
    ? enemies.filter(e => (effectiveLaneByAccount.get(e.accountId) ?? e.assignedLane) === targetEffectiveLane)
    : []
  const durationMin = Math.max(1, match.durationS / 60)

  const slots: SlotSets = {
    targetSlot: targetPlayer.playerSlot,
    enemySlots: new Set(enemies.map(p => p.playerSlot)),
    laneEnemySlots: new Set(laneEnemies.map(p => p.playerSlot)),
    allySlots: new Set(allies.map(p => p.playerSlot)),
    teamSlots: new Set(teamPlayers.map(p => p.playerSlot)),
  }

  const agg = aggregateMatrixMetrics(match, slots)
  const hasMatrixIncoming = estimateFallbackDamage(agg, targetPlayer, enemies, allies)
  const preMitBreakdown = toBreakdown({
    bullet: agg.inPost.bullet + agg.inMitigated.bullet,
    spirit: agg.inPost.spirit + agg.inMitigated.spirit,
    melee: agg.inPost.melee + agg.inMitigated.melee,
  })
  const lethalBreakdown = tripleTotal(agg.inLethal) > 0
    ? toBreakdown(agg.inLethal)
    : undefined
  const blendedShares = buildBlendedIncomingShares(preMitBreakdown, lethalBreakdown)
  const mitigatedTotal = tripleTotal(agg.inMitigated)

  const dominantType = resolveDominantOutgoing(agg.outDmg)
  const allyBreakdown = toBreakdown(agg.allyOut)
  const roster = inspectEnemyRoster(enemies, slots.laneEnemySlots, agg.outByEnemySlot, catalog)
  const allyAntiHeal = inspectAllyAntiHeal(allies, catalog)
  const healing = computeEnemyHealingSummary(agg, enemies, teamPlayers, allyAntiHeal, durationMin)
  const playerCombatEhp = computePlayerCombatEhp(targetPlayer, catalog, blendedShares)
  const laneBreakdown = resolveLaneThreatBreakdown(agg, laneEnemies, blendedShares)

  const enemyMedianNetWorth = computeMedian(enemies.map(e => e.netWorth))
  const netWorthDiffPct = enemyMedianNetWorth > 0
    ? Math.round(((targetPlayer.netWorth - enemyMedianNetWorth) / enemyMedianNetWorth) * 100)
    : 0

  const hardCcSec = Number((agg.hardCcMs / 1000).toFixed(1))
  const slowCcSec = Number((agg.slowCcMs / 1000).toFixed(1))
  const topCcTypes = [
    ...agg.ccByLabel.entries(),
  ]
    .map(([label, ms]) => ({
      label,
      seconds: Number((ms / 1000).toFixed(1)),
    }))
    .filter(entry => entry.seconds >= 0.5)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 4)

  const severities = computeSeverities({
    blendedShares,
    dominantType,
    healingPerMin: healing.perMin,
    sustainToDamageRatioPct: healing.details.sustainToDamageRatioPct,
    roster,
    hardCcSec,
    slowCcSec,
    durationMin,
  })

  const topSources = buildTopDamageSources(agg.specificSources, match, catalog)

  return {
    incomingDamage: {
      bullet: preMitBreakdown.bullet,
      spirit: preMitBreakdown.spirit,
      melee: preMitBreakdown.melee,
      total: preMitBreakdown.total,
      bulletPct: blendedShares.bulletPct,
      spiritPct: blendedShares.spiritPct,
      meleePct: blendedShares.meleePct,
      preMitigation: preMitBreakdown,
      mitigated: mitigatedTotal > 0
        ? {
            bullet: Math.round(agg.inMitigated.bullet),
            spirit: Math.round(agg.inMitigated.spirit),
            melee: Math.round(agg.inMitigated.melee),
            total: Math.round(mitigatedTotal),
          }
        : undefined,
      lethal: lethalBreakdown,
      byPhase: agg.hasPhaseData
        ? {
            lane: toBreakdown(agg.phaseLane),
            mid: toBreakdown(agg.phaseMid),
            late: toBreakdown(agg.phaseLate),
          }
        : undefined,
      topSources: topSources.length > 0
        ? topSources
        : undefined,
    },
    outgoingDamage: {
      bullet: Math.round(agg.outDmg.bullet),
      spirit: Math.round(agg.outDmg.spirit),
      melee: Math.round(agg.outDmg.melee),
      dominantType,
    },
    enemyHealingTotal: healing.total,
    enemyHealingPerMin: healing.perMin,
    enemySustainItemCount: roster.enemySustainItemCount,
    enemyHealingDetails: healing.details,
    enemyCcSeconds: {
      hardCc: hardCcSec,
      hardCcPerMin: Number((hardCcSec / durationMin).toFixed(2)),
      slow: slowCcSec,
      total: Number(((agg.hardCcMs + agg.slowCcMs) / 1000).toFixed(1)),
      topTypes: topCcTypes,
    },
    enemyDefenses: {
      bulletResistItems: roster.enemyBulletResistItems,
      spiritResistItems: roster.enemySpiritResistItems,
      avgBulletResistPct: roster.avgBulletResistPct,
      avgSpiritResistPct: roster.avgSpiritResistPct,
      weightedBulletResistPct: roster.weightedBulletResistPct,
      weightedSpiritResistPct: roster.weightedSpiritResistPct,
    },
    playerCombatEhp,
    enemyMobilityThreats: roster.enemyMobilityThreats,
    severities,
    context: {
      economyState: resolveEconomyState(netWorthDiffPct),
      netWorthDiffPct,
      focusPressure: computeFocusPressure(agg, targetPlayer, teamPlayers),
      playerArchetype: detectPlayerArchetype(targetPlayer, catalog, dominantType),
      allyDamageSplit: {
        bulletPct: allyBreakdown.bulletPct,
        spiritPct: allyBreakdown.spiritPct,
        meleePct: allyBreakdown.meleePct,
        skewedType: resolveAllySkewedType(allies.length, allyBreakdown),
      },
      laneOpponents: laneEnemies.map(e => ({
        accountId: e.accountId,
        heroId: e.heroId,
        heroName: catalog.heroes[e.heroId]?.name ?? `Hero #${e.heroId}`,
      })),
      laneThreat: {
        bulletPct: laneBreakdown.bulletPct,
        spiritPct: laneBreakdown.spiritPct,
        meleePct: laneBreakdown.meleePct,
        hasHighSustain: roster.laneHasHighSustain,
        hasHighCc: agg.laneHardCcMs >= (agg.hasPhaseData
          ? 3500
          : 6000),
      },
    },
    dataSource: hasMatrixIncoming
      ? 'damage_matrix'
      : 'player_stats_fallback',
  }
}
