import type {
  DeadlockCatalog,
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
  if (value >= highThreshold) return 'high'
  if (value >= mediumThreshold) return 'medium'
  return 'low'
}

export function getFinalOwnedItemIds(player: MatchPlayer): number[] {
  return player.items
    .filter((entry) => entry.soldTimeS === 0)
    .map((entry) => entry.itemId)
}

/**
 * Extracts a match-specific threat profile for the selected player from
 * `damage_matrix` (when present) and enemy hero kits / inventories.
 */
export function buildThreatProfile(
  match: NormalizedMatch,
  targetPlayer: MatchPlayer,
  catalog: DeadlockCatalog,
): ThreatProfile {
  const enemies = match.players.filter((p) => p.team !== targetPlayer.team)
  const enemySlots = new Set(enemies.map((p) => p.playerSlot))
  const durationMin = Math.max(1, match.durationS / 60)

  let inBullet = 0
  let inSpirit = 0
  let inMelee = 0
  let outBullet = 0
  let outSpirit = 0
  let outMelee = 0
  let enemyHealingMatrix = 0
  let hardCcMs = 0
  let slowCcMs = 0
  const ccByLabel = new Map<string, number>()

  for (const dealer of match.damageMatrix) {
    const dealerIsEnemy = enemySlots.has(dealer.dealerSlot)
    const dealerIsSelf = dealer.dealerSlot === targetPlayer.playerSlot

    for (const src of dealer.sources) {
      // stat_type === 0 -> hero-to-hero damage; summary buckets are Bullet / Ability / Melee
      if (src.statType === 0) {
        if (dealerIsEnemy) {
          for (const tp of src.targets) {
            if (tp.targetSlot !== targetPlayer.playerSlot) continue
            if (src.sourceName === 'Bullet') inBullet += tp.finalValue
            else if (src.sourceName === 'Ability') inSpirit += tp.finalValue
            else if (src.sourceName === 'Melee') inMelee += tp.finalValue
          }
        }
        if (dealerIsSelf) {
          for (const tp of src.targets) {
            if (!enemySlots.has(tp.targetSlot)) continue
            if (src.sourceName === 'Bullet') outBullet += tp.finalValue
            else if (src.sourceName === 'Ability') outSpirit += tp.finalValue
            else if (src.sourceName === 'Melee') outMelee += tp.finalValue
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
          if (tp.targetSlot !== targetPlayer.playerSlot) continue
          const hardLabel = HARD_CC_NAMES[src.sourceName]
          const softLabel = SOFT_CC_NAMES[src.sourceName]
          if (hardLabel) {
            hardCcMs += tp.finalValue
            ccByLabel.set(hardLabel, (ccByLabel.get(hardLabel) ?? 0) + tp.finalValue)
          } else if (softLabel) {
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
    const ratioSum = enemyWeaponPower + enemyTechPower
    inBullet = Math.round(baseTaken * (enemyWeaponPower / ratioSum) * 0.92)
    inSpirit = Math.round(baseTaken * (enemyTechPower / ratioSum) * 0.92)
    inMelee = Math.max(0, baseTaken - inBullet - inSpirit)
  }

  if (outBullet + outSpirit + outMelee === 0) {
    outBullet = Math.max(0, targetPlayer.totals.weaponPower * 100 + targetPlayer.totals.bulletKills * 1000)
    outSpirit = Math.max(0, targetPlayer.totals.techPower * 100 + targetPlayer.totals.abilityKills * 1000)
    outMelee = Math.max(0, targetPlayer.totals.meleeKills * 800)
  }

  const inTotal = Math.max(1, inBullet + inSpirit + inMelee)
  const bulletPct = Math.round((inBullet / inTotal) * 100)
  const spiritPct = Math.round((inSpirit / inTotal) * 100)
  const meleePct = Math.max(0, 100 - bulletPct - spiritPct)

  const outTotal = Math.max(1, outBullet + outSpirit + outMelee)
  const outBulletShare = outBullet / outTotal
  const outSpiritShare = outSpirit / outTotal
  const dominantType: ThreatProfile['outgoingDamage']['dominantType'] =
    outBulletShare >= 0.58 ? 'bullet' : outSpiritShare >= 0.58 ? 'spirit' : 'hybrid'

  // Enemy healing total: use max of damage_matrix healing and summed player stats healing
  const enemyStatsHealing = enemies.reduce(
    (sum, e) => sum + e.totals.playerHealing + e.totals.selfHealing + e.totals.teammateHealing,
    0,
  )
  const enemyHealingTotal = Math.max(enemyHealingMatrix, enemyStatsHealing)
  const enemyHealingPerMin = Math.round(enemyHealingTotal / durationMin)

  // Inspect enemy inventories & hero kits
  let enemySustainItemCount = 0
  let enemyBulletResistItems = 0
  let enemySpiritResistItems = 0
  let enemyMobilityThreats = 0
  let enemySustainHeroes = 0

  for (const enemy of enemies) {
    const hero = catalog.heroes[enemy.heroId]
    if (hero) {
      if (HIGH_MOBILITY_OR_CHANNEL_HEROES.has(hero.className)) enemyMobilityThreats += 1
      if (HIGH_SUSTAIN_HEROES.has(hero.className)) enemySustainHeroes += 1
    }

    const ownedIds = new Set(getFinalOwnedItemIds(enemy))
    for (const itemId of ownedIds) {
      const item = catalog.items[itemId]
      if (!item) continue
      const tags = getItemTags(item.className)
      if (tags.includes('sustain_source')) enemySustainItemCount += 1
      if (tags.includes('bullet_defense')) enemyBulletResistItems += 1
      if (tags.includes('spirit_defense')) enemySpiritResistItems += 1
    }
  }

  const hardCcSec = Number((hardCcMs / 1000).toFixed(1))
  const slowCcSec = Number((slowCcMs / 1000).toFixed(1))
  const totalCcSec = Number(((hardCcMs + slowCcMs) / 1000).toFixed(1))

  const topCcTypes = [...ccByLabel.entries()]
    .map(([label, ms]) => ({ label, seconds: Number((ms / 1000).toFixed(1)) }))
    .filter((entry) => entry.seconds >= 0.5)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 4)

  // Severity classification
  const spiritThreat = classifySeverity(spiritPct, 42, 54)
  const bulletThreat = classifySeverity(bulletPct, 42, 54)
  const healScore = enemyHealingPerMin + enemySustainItemCount * 350 + enemySustainHeroes * 550
  const healThreat = classifySeverity(healScore, 2400, 4200)
  const ccThreat = classifySeverity(hardCcSec + slowCcSec * 0.25, 16, 30)
  const mobilityThreat = classifySeverity(enemyMobilityThreats, 2, 3)

  const relevantEnemyArmor =
    dominantType === 'bullet'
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
    dataSource,
  }
}
