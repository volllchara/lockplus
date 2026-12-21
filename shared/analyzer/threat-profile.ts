import type {
  DeadlockCatalog,
  MatchContextSignals,
  MatchPlayer,
  NormalizedMatch,
  ThreatProfile,
  ThreatSeverity,
} from '../types/deadlock'
import {
  getItemTags,
  HIGH_MOBILITY_OR_CHANNEL_HEROES,
  HIGH_SUSTAIN_HEROES,
} from './item-tags'

const HARD_CC_NAMES: Record<string, string> = {
  Citadel_Graph_CrowdControl_Stun: 'Оглушение (Stun)',
  Citadel_Graph_CrowdControl_Silence: 'Безмолвие (Silence)',
  Citadel_Graph_CrowdControl_Root: 'Оцепенение (Root)',
  Citadel_Graph_CrowdControl_Fear: 'Страх (Fear)',
  Citadel_Graph_CrowdControl_Sleep: 'Сон (Sleep)',
  Citadel_Graph_CrowdControl_Disarm: 'Обезоруживание (Disarm)',
  Citadel_Graph_CrowdControl_Tether: 'Привязка (Tether)',
}

const SOFT_CC_NAMES: Record<string, string> = {
  Citadel_Graph_CrowdControl_Slow: 'Замедление (Slow)',
}

function classifySeverity(value: number, mediumThreshold: number, highThreshold: number): ThreatSeverity {
  if (value >= highThreshold)
    return 'high'
  if (value >= mediumThreshold)
    return 'medium'
  return 'low'
}

function computeMedian(values: number[]): number {
  if (values.length === 0)
    return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1)
    return sorted[mid]!
  return (sorted[mid - 1]! + sorted[mid]!) / 2
}

export function getFinalOwnedItemIds(player: MatchPlayer): number[] {
  return player.items
    .filter(entry => entry.soldTimeS === 0)
    .map(entry => entry.itemId)
}

/**
 * Extracts a match-specific threat profile and contextual signals for the selected player
 * from `damage_matrix` (when present), lane assignments, ally damage split, economy state,
 * and enemy hero kits / inventories.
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

  const enemySlots = new Set(enemies.map(p => p.playerSlot))
  const allySlots = new Set(allies.map(p => p.playerSlot))
  const teamSlots = new Set(teamPlayers.map(p => p.playerSlot))
  const laneEnemies
    = targetPlayer.assignedLane > 0
      ? enemies.filter(e => e.assignedLane === targetPlayer.assignedLane)
      : []
  const laneEnemySlots = new Set(laneEnemies.map(p => p.playerSlot))
  const durationMin = Math.max(1, match.durationS / 60)

  let inBullet = 0
  let inSpirit = 0
  let inMelee = 0
  let outBullet = 0
  let outSpirit = 0
  let outMelee = 0
  let laneInBullet = 0
  let laneInSpirit = 0
  let laneInMelee = 0
  let laneHardCcMs = 0
  let allyOutBullet = 0
  let allyOutSpirit = 0
  let allyOutMelee = 0
  const incomingByTeamSlot = new Map<number, number>()
  let enemyHealingMatrix = 0
  let hardCcMs = 0
  let slowCcMs = 0
  const ccByLabel = new Map<string, number>()

  for (const dealer of match.damageMatrix) {
    const dealerIsEnemy = enemySlots.has(dealer.dealerSlot)
    const dealerIsLaneEnemy = laneEnemySlots.has(dealer.dealerSlot)
    const dealerIsSelf = dealer.dealerSlot === targetPlayer.playerSlot
    const dealerIsAlly = allySlots.has(dealer.dealerSlot)

    for (const src of dealer.sources) {
      // stat_type === 0 -> hero-to-hero damage; summary buckets are Bullet / Ability / Melee
      if (src.statType === 0) {
        if (dealerIsEnemy) {
          for (const tp of src.targets) {
            if (teamSlots.has(tp.targetSlot)) {
              incomingByTeamSlot.set(
                tp.targetSlot,
                (incomingByTeamSlot.get(tp.targetSlot) ?? 0) + tp.finalValue,
              )
            }
            if (tp.targetSlot !== targetPlayer.playerSlot)
              continue
            if (src.sourceName === 'Bullet') {
              inBullet += tp.finalValue
              if (dealerIsLaneEnemy)
                laneInBullet += tp.finalValue
            }
            else if (src.sourceName === 'Ability') {
              inSpirit += tp.finalValue
              if (dealerIsLaneEnemy)
                laneInSpirit += tp.finalValue
            }
            else if (src.sourceName === 'Melee') {
              inMelee += tp.finalValue
              if (dealerIsLaneEnemy)
                laneInMelee += tp.finalValue
            }
          }
        }
        if (dealerIsSelf) {
          for (const tp of src.targets) {
            if (!enemySlots.has(tp.targetSlot))
              continue
            if (src.sourceName === 'Bullet')
              outBullet += tp.finalValue
            else if (src.sourceName === 'Ability')
              outSpirit += tp.finalValue
            else if (src.sourceName === 'Melee')
              outMelee += tp.finalValue
          }
        }
        if (dealerIsAlly) {
          for (const tp of src.targets) {
            if (!enemySlots.has(tp.targetSlot))
              continue
            if (src.sourceName === 'Bullet')
              allyOutBullet += tp.finalValue
            else if (src.sourceName === 'Ability')
              allyOutSpirit += tp.finalValue
            else if (src.sourceName === 'Melee')
              allyOutMelee += tp.finalValue
          }
        }
      }

      // stat_type === 1 -> healing
      if (src.statType === 1 && dealerIsEnemy) {
        for (const tp of src.targets) {
          if (enemySlots.has(tp.targetSlot)) {
            enemyHealingMatrix += tp.finalValue
          }
        }
      }

      // stat_type === 6 -> crowd control duration in milliseconds
      if (src.statType === 6 && dealerIsEnemy) {
        for (const tp of src.targets) {
          if (tp.targetSlot !== targetPlayer.playerSlot)
            continue
          const hardLabel = HARD_CC_NAMES[src.sourceName]
          const softLabel = SOFT_CC_NAMES[src.sourceName]
          if (hardLabel) {
            hardCcMs += tp.finalValue
            if (dealerIsLaneEnemy)
              laneHardCcMs += tp.finalValue
            ccByLabel.set(hardLabel, (ccByLabel.get(hardLabel) ?? 0) + tp.finalValue)
          }
          else if (softLabel) {
            slowCcMs += tp.finalValue
            ccByLabel.set(softLabel, (ccByLabel.get(softLabel) ?? 0) + tp.finalValue)
          }
        }
      }
    }
  }

  const hasMatrixIncoming = inBullet + inSpirit + inMelee > 0
  const dataSource: ThreatProfile['dataSource'] = hasMatrixIncoming
    ? 'damage_matrix'
    : 'player_stats_fallback'

  // Fallback estimation if damage_matrix is absent or incomplete
  if (!hasMatrixIncoming) {
    const enemyWeaponPower = enemies.reduce((sum, e) => sum + Math.max(10, e.totals.weaponPower), 0)
    const enemyTechPower = enemies.reduce((sum, e) => sum + Math.max(10, e.totals.techPower), 0)
    const baseTaken = Math.max(1000, targetPlayer.totals.playerDamageTaken)
    const ratioSum = Math.max(1, enemyWeaponPower + enemyTechPower)
    inBullet = Math.round(baseTaken * (enemyWeaponPower / ratioSum) * 0.92)
    inSpirit = Math.round(baseTaken * (enemyTechPower / ratioSum) * 0.92)
    inMelee = Math.max(0, baseTaken - inBullet - inSpirit)
  }

  if (outBullet + outSpirit + outMelee === 0) {
    outBullet = Math.max(0, targetPlayer.totals.weaponPower * 100 + targetPlayer.totals.bulletKills * 1000)
    outSpirit = Math.max(0, targetPlayer.totals.techPower * 100 + targetPlayer.totals.abilityKills * 1000)
    outMelee = Math.max(0, targetPlayer.totals.meleeKills * 800)
  }

  if (allyOutBullet + allyOutSpirit + allyOutMelee === 0 && allies.length > 0) {
    for (const a of allies) {
      allyOutBullet += Math.max(0, a.totals.weaponPower * 100 + a.totals.bulletKills * 1000)
      allyOutSpirit += Math.max(0, a.totals.techPower * 100 + a.totals.abilityKills * 1000)
      allyOutMelee += Math.max(0, a.totals.meleeKills * 800)
    }
  }

  const inTotal = Math.max(1, inBullet + inSpirit + inMelee)
  const bulletPct = Math.round((inBullet / inTotal) * 100)
  const spiritPct = Math.round((inSpirit / inTotal) * 100)
  const meleePct = Math.max(0, 100 - bulletPct - spiritPct)

  const outTotal = Math.max(1, outBullet + outSpirit + outMelee)
  const outBulletShare = outBullet / outTotal
  const outSpiritShare = outSpirit / outTotal
  const dominantType: ThreatProfile['outgoingDamage']['dominantType']
    = outBulletShare >= 0.58
      ? 'bullet'
      : outSpiritShare >= 0.58
        ? 'spirit'
        : 'hybrid'

  // Ally damage balance (helps detect full-Gun or full-Spirit ally teams)
  const allyOutTotal = Math.max(1, allyOutBullet + allyOutSpirit + allyOutMelee)
  const allyBulletPct = Math.round((allyOutBullet / allyOutTotal) * 100)
  const allySpiritPct = Math.round((allyOutSpirit / allyOutTotal) * 100)
  const allyMeleePct = Math.max(0, 100 - allyBulletPct - allySpiritPct)
  const allySkewedType: MatchContextSignals['allyDamageSplit']['skewedType']
    = allies.length === 0
      ? 'balanced'
      : allyBulletPct >= 62
        ? 'bullet'
        : allySpiritPct >= 62
          ? 'spirit'
          : 'balanced'

  // Fix: avoid double-counting healing (`playerHealing` overlaps `selfHealing + teammateHealing`).
  // Prefer exact `damage_matrix` healing when present; otherwise take per-player max without summing overlapping fields.
  const enemyStatsHealing = enemies.reduce(
    (sum, e) => sum + Math.max(e.totals.playerHealing, e.totals.selfHealing + e.totals.teammateHealing),
    0,
  )
  const enemyHealingTotal = enemyHealingMatrix > 0
    ? enemyHealingMatrix
    : enemyStatsHealing
  const enemyHealingPerMin = Math.round(enemyHealingTotal / durationMin)

  // Inspect enemy inventories & hero kits
  let enemySustainItemCount = 0
  let enemyBulletResistItems = 0
  let enemySpiritResistItems = 0
  let enemyMobilityThreats = 0
  let enemySustainHeroes = 0
  let laneHasHighSustain = false

  for (const enemy of enemies) {
    const isLane = laneEnemySlots.has(enemy.playerSlot)
    const hero = catalog.heroes[enemy.heroId]
    if (hero) {
      if (HIGH_MOBILITY_OR_CHANNEL_HEROES.has(hero.className))
        enemyMobilityThreats += 1
      if (HIGH_SUSTAIN_HEROES.has(hero.className)) {
        enemySustainHeroes += 1
        if (isLane)
          laneHasHighSustain = true
      }
    }

    const ownedIds = new Set(getFinalOwnedItemIds(enemy))
    for (const itemId of ownedIds) {
      const item = catalog.items[itemId]
      if (!item)
        continue
      const tags = getItemTags(item.className, item.shopFilters)
      if (tags.includes('sustain_source')) {
        enemySustainItemCount += 1
        if (isLane)
          laneHasHighSustain = true
      }
      if (tags.includes('bullet_defense'))
        enemyBulletResistItems += 1
      if (tags.includes('spirit_defense'))
        enemySpiritResistItems += 1
    }
  }

  // Lane threat breakdown (falls back to lane opponents' weapon/tech power when damage_matrix lacks lane rows)
  if (laneInBullet + laneInSpirit + laneInMelee === 0 && laneEnemies.length > 0) {
    const lw = laneEnemies.reduce((sum, e) => sum + Math.max(10, e.totals.weaponPower), 0)
    const lt = laneEnemies.reduce((sum, e) => sum + Math.max(10, e.totals.techPower), 0)
    const lSum = Math.max(1, lw + lt)
    laneInBullet = Math.round((lw / lSum) * 92)
    laneInSpirit = Math.round((lt / lSum) * 92)
    laneInMelee = Math.max(0, 100 - laneInBullet - laneInSpirit)
  }
  const laneInTotal = Math.max(1, laneInBullet + laneInSpirit + laneInMelee)
  const laneBulletPct = laneEnemies.length > 0
    ? Math.round((laneInBullet / laneInTotal) * 100)
    : bulletPct
  const laneSpiritPct = laneEnemies.length > 0
    ? Math.round((laneInSpirit / laneInTotal) * 100)
    : spiritPct
  const laneMeleePct = laneEnemies.length > 0
    ? Math.max(0, 100 - laneBulletPct - laneSpiritPct)
    : meleePct

  // Economy state (ahead / even / behind vs enemy median net worth)
  const enemyMedianNetWorth = computeMedian(enemies.map(e => e.netWorth))
  const netWorthDiffPct
    = enemyMedianNetWorth > 0
      ? Math.round(((targetPlayer.netWorth - enemyMedianNetWorth) / enemyMedianNetWorth) * 100)
      : 0
  const economyState: MatchContextSignals['economyState']
    = netWorthDiffPct >= 12
      ? 'ahead'
      : netWorthDiffPct <= -12
        ? 'behind'
        : 'even'

  // Focus pressure (how heavily enemies targeted this player compared to teammates)
  let playerTakenMetric: number
  let teamAvgTakenMetric: number
  if (incomingByTeamSlot.size > 0) {
    playerTakenMetric = incomingByTeamSlot.get(targetPlayer.playerSlot) ?? 0
    const teamSum = [
      ...incomingByTeamSlot.values(),
    ].reduce((s, v) => s + v, 0)
    teamAvgTakenMetric = teamSum / Math.max(1, teamPlayers.length)
  }
  else {
    playerTakenMetric = targetPlayer.totals.playerDamageTaken
    const teamSum = teamPlayers.reduce((s, p) => s + p.totals.playerDamageTaken, 0)
    teamAvgTakenMetric = teamSum / Math.max(1, teamPlayers.length)
  }
  const focusPressure
    = teamAvgTakenMetric > 0
      ? Number(Math.max(0.5, Math.min(2.5, playerTakenMetric / teamAvgTakenMetric)).toFixed(2))
      : 1

  // Player archetype detected from actual inventory soul split + outgoing damage profile
  const actualSouls = { weapon: 0, vitality: 0, spirit: 0 }
  for (const itemId of new Set(getFinalOwnedItemIds(targetPlayer))) {
    const item = catalog.items[itemId]
    if (!item || !item.shopable)
      continue
    actualSouls[item.slotType] += item.cost
  }
  const actualSoulsTotal = actualSouls.weapon + actualSouls.vitality + actualSouls.spirit
  let playerArchetype: MatchContextSignals['playerArchetype'] = 'hybrid'
  if (actualSoulsTotal > 0) {
    const wShare = actualSouls.weapon / actualSoulsTotal
    const vShare = actualSouls.vitality / actualSoulsTotal
    const sShare = actualSouls.spirit / actualSoulsTotal
    if (vShare >= 0.44) {
      playerArchetype = 'vitality'
    }
    else if (sShare >= 0.45 || (dominantType === 'spirit' && sShare >= wShare * 0.85)) {
      playerArchetype = 'spirit'
    }
    else if (wShare >= 0.45 || (dominantType === 'bullet' && wShare >= sShare * 0.85)) {
      playerArchetype = 'weapon'
    }
  }
  else if (dominantType === 'bullet') {
    playerArchetype = 'weapon'
  }
  else if (dominantType === 'spirit') {
    playerArchetype = 'spirit'
  }

  const hardCcSec = Number((hardCcMs / 1000).toFixed(1))
  const slowCcSec = Number((slowCcMs / 1000).toFixed(1))
  const totalCcSec = Number(((hardCcMs + slowCcMs) / 1000).toFixed(1))

  const topCcTypes = [
    ...ccByLabel.entries(),
  ]
    .map(([label, ms]) => ({
      label,
      seconds: Number((ms / 1000).toFixed(1)),
    }))
    .filter(entry => entry.seconds >= 0.5)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 4)

  // Severity classification
  const spiritThreat = classifySeverity(spiritPct, 42, 54)
  const bulletThreat = classifySeverity(bulletPct, 42, 54)
  const healScore = enemyHealingPerMin + enemySustainItemCount * 350 + enemySustainHeroes * 550
  const healThreat = classifySeverity(healScore, 2400, 4200)
  const ccThreat = classifySeverity(hardCcSec + slowCcSec * 0.25, 16, 30)
  const mobilityThreat = classifySeverity(enemyMobilityThreats, 2, 3)

  const relevantEnemyArmor
    = dominantType === 'bullet'
      ? enemyBulletResistItems
      : dominantType === 'spirit'
        ? enemySpiritResistItems
        : Math.max(enemyBulletResistItems, enemySpiritResistItems)
  const armorShredNeed = classifySeverity(relevantEnemyArmor, 3, 5)

  return {
    incomingDamage: {
      bullet: Math.round(inBullet),
      spirit: Math.round(inSpirit),
      melee: Math.round(inMelee),
      total: Math.round(inBullet + inSpirit + inMelee),
      bulletPct,
      spiritPct,
      meleePct,
    },
    outgoingDamage: {
      bullet: Math.round(outBullet),
      spirit: Math.round(outSpirit),
      melee: Math.round(outMelee),
      dominantType,
    },
    enemyHealingTotal: Math.round(enemyHealingTotal),
    enemyHealingPerMin,
    enemySustainItemCount,
    enemyCcSeconds: {
      hardCc: hardCcSec,
      slow: slowCcSec,
      total: totalCcSec,
      topTypes: topCcTypes,
    },
    enemyDefenses: {
      bulletResistItems: enemyBulletResistItems,
      spiritResistItems: enemySpiritResistItems,
    },
    enemyMobilityThreats,
    severities: {
      spiritThreat,
      bulletThreat,
      healThreat,
      ccThreat,
      mobilityThreat,
      armorShredNeed,
    },
    context: {
      economyState,
      netWorthDiffPct,
      focusPressure,
      playerArchetype,
      allyDamageSplit: {
        bulletPct: allyBulletPct,
        spiritPct: allySpiritPct,
        meleePct: allyMeleePct,
        skewedType: allySkewedType,
      },
      laneOpponents: laneEnemies.map(e => ({
        accountId: e.accountId,
        heroId: e.heroId,
        heroName: catalog.heroes[e.heroId]?.name ?? `Hero #${e.heroId}`,
      })),
      laneThreat: {
        bulletPct: laneBulletPct,
        spiritPct: laneSpiritPct,
        meleePct: laneMeleePct,
        hasHighSustain: laneHasHighSustain,
        hasHighCc: laneHardCcMs >= 6000,
      },
    },
    dataSource,
  }
}
