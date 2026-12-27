import type { DeadlockCatalog, NormalizedMatch } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { DEFAULT_HERO_COST_BONUSES } from '../../shared/analyzer/investments'
import { buildThreatProfile } from '../../shared/analyzer/threat-profile'

function createCatalog(): DeadlockCatalog {
  return {
    heroes: {
      1: {
        id: 1,
        className: 'hero_inferno',
        name: 'Infernus',
        heroType: 'marksman',
        cardImage: '',
        smallImage: '',
        verticalImage: '',
        backgroundImage: '',
        nameSvg: null,
        accentColor: null,
        costBonuses: DEFAULT_HERO_COST_BONUSES,
      },
      2: {
        id: 2,
        className: 'hero_hornet',
        name: 'Vindicta',
        heroType: 'marksman',
        cardImage: '',
        smallImage: '',
        verticalImage: '',
        backgroundImage: '',
        nameSvg: null,
        accentColor: null,
        costBonuses: DEFAULT_HERO_COST_BONUSES,
      },
      3: {
        id: 3,
        className: 'hero_atlas',
        name: 'Abrams',
        heroType: 'brawler',
        cardImage: '',
        smallImage: '',
        verticalImage: '',
        backgroundImage: '',
        nameSvg: null,
        accentColor: null,
        costBonuses: DEFAULT_HERO_COST_BONUSES,
      },
    },
    items: {
      100: {
        id: 100,
        className: 'upgrade_damage_recycler',
        name: 'Leech',
        slotType: 'vitality',
        tier: 4,
        cost: 6400,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
      101: {
        id: 101,
        className: 'upgrade_improved_bullet_armor',
        name: 'Bullet Resilience',
        slotType: 'vitality',
        tier: 3,
        cost: 3200,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
    },
    ranks: {},
  }
}

function createMatch(): NormalizedMatch {
  return {
    matchId: 999,
    durationS: 1800,
    startTime: 1797000000,
    winningTeam: 0,
    gameMode: 1,
    matchMode: 1,
    averageBadge: 85,
    players: [
      {
        accountId: 10,
        personaName: 'SelfPlayer',
        avatarUrl: null,
        playerSlot: 1,
        team: 0,
        heroId: 1,
        kills: 8,
        deaths: 5,
        assists: 10,
        netWorth: 42000,
        lastHits: 180,
        denies: 10,
        assignedLane: 1,
        level: 25,
        rankBadge: 85,
        items: [],
        totals: {
          playerDamage: 38000,
          playerDamageTaken: 35000,
          playerHealing: 5000,
          selfHealing: 3000,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 4000,
          weaponPower: 180,
          techPower: 90,
          bulletKills: 6,
          abilityKills: 2,
          meleeKills: 0,
        },
      },
      {
        accountId: 20,
        personaName: 'EnemyCarry',
        avatarUrl: null,
        playerSlot: 7,
        team: 1,
        heroId: 2,
        kills: 11,
        deaths: 4,
        assists: 9,
        netWorth: 48000,
        lastHits: 210,
        denies: 15,
        assignedLane: 1,
        level: 26,
        rankBadge: 86,
        items: [
          { itemId: 100, gameTimeS: 1400, soldTimeS: 0 },
          { itemId: 101, gameTimeS: 1100, soldTimeS: 0 },
        ],
        totals: {
          playerDamage: 45000,
          playerDamageTaken: 28000,
          playerHealing: 60000,
          selfHealing: 45000,
          teammateHealing: 5000,
          healPrevented: 0,
          damageMitigated: 5000,
          weaponPower: 200,
          techPower: 120,
          bulletKills: 4,
          abilityKills: 7,
          meleeKills: 0,
        },
      },
      {
        accountId: 21,
        personaName: 'EnemyTank',
        avatarUrl: null,
        playerSlot: 8,
        team: 1,
        heroId: 3,
        kills: 5,
        deaths: 6,
        assists: 14,
        netWorth: 40000,
        lastHits: 160,
        denies: 8,
        assignedLane: 2,
        level: 24,
        rankBadge: 84,
        items: [
          { itemId: 100, gameTimeS: 1500, soldTimeS: 0 },
          { itemId: 101, gameTimeS: 1000, soldTimeS: 0 },
        ],
        totals: {
          playerDamage: 30000,
          playerDamageTaken: 55000,
          playerHealing: 50000,
          selfHealing: 30000,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 12000,
          weaponPower: 110,
          techPower: 150,
          bulletKills: 1,
          abilityKills: 4,
          meleeKills: 0,
        },
      },
    ],
    damageMatrix: [
      {
        dealerSlot: 7,
        sources: [
          {
            statType: 0,
            sourceName: 'Ability',
            targets: [
              { targetSlot: 1, finalValue: 24000 },
            ],
          },
          {
            statType: 0,
            sourceName: 'Bullet',
            targets: [
              { targetSlot: 1, finalValue: 10000 },
            ],
          },
          {
            statType: 6,
            sourceName: 'Citadel_Graph_CrowdControl_Stun',
            targets: [
              { targetSlot: 1, finalValue: 22000 },
            ],
          },
          {
            statType: 6,
            sourceName: 'Citadel_Graph_CrowdControl_Silence',
            targets: [
              { targetSlot: 1, finalValue: 12000 },
            ],
          },
        ],
      },
      {
        dealerSlot: 1,
        sources: [
          {
            statType: 0,
            sourceName: 'Bullet',
            targets: [
              { targetSlot: 7, finalValue: 26000 },
            ],
          },
          {
            statType: 0,
            sourceName: 'Ability',
            targets: [
              { targetSlot: 7, finalValue: 8000 },
            ],
          },
        ],
      },
    ],
  }
}

describe('buildThreatProfile', () => {
  it('extracts incoming damage split, healing threat, and hard CC from damage_matrix', () => {
    const match = createMatch()
    const catalog = createCatalog()
    const target = match.players[0]!

    const profile = buildThreatProfile(match, target, catalog)

    expect(profile.dataSource).toBe('damage_matrix')
    expect(profile.incomingDamage.spiritPct).toBe(71)
    expect(profile.incomingDamage.bulletPct).toBe(29)
    expect(profile.severities.spiritThreat).toBe('high')
    expect(profile.severities.healThreat).toBe('high')
    expect(profile.enemyCcSeconds.hardCc).toBe(34)
    expect(profile.severities.ccThreat).toBe('high')
    expect(profile.outgoingDamage.dominantType).toBe('bullet')
    expect(profile.enemyDefenses.bulletResistItems).toBe(2)
  })

  it('falls back gracefully when damage_matrix is empty', () => {
    const match = createMatch()
    match.damageMatrix = []
    const catalog = createCatalog()
    const target = match.players[0]!

    const profile = buildThreatProfile(match, target, catalog)

    expect(profile.dataSource).toBe('player_stats_fallback')
    expect(profile.incomingDamage.total).toBeGreaterThan(0)
    expect(
      profile.incomingDamage.bulletPct
      + profile.incomingDamage.spiritPct
      + profile.incomingDamage.meleePct,
    ).toBe(100)
  })

  it('does not double-count overlapping playerHealing + selfHealing + teammateHealing and detects lane & economy context', () => {
    const match = createMatch()
    // Simulate overlapping stats fields (playerHealing already includes self + teammate)
    const enemy = match.players[1]!
    enemy.totals.playerHealing = 10000
    enemy.totals.selfHealing = 6000
    enemy.totals.teammateHealing = 4000
    // Empty damageMatrix to test fallback healing formula
    match.damageMatrix = []

    const catalog = createCatalog()
    const profile = buildThreatProfile(match, match.players[0]!, catalog)

    // Without double-counting, total enemy healing must NOT be 10000 + 6000 + 4000 = 20000
    const expectedNonDoubled = match.players
      .filter(p => p.team !== match.players[0]!.team)
      .reduce((s, e) => s + Math.max(e.totals.playerHealing, e.totals.selfHealing + e.totals.teammateHealing), 0)
    expect(profile.enemyHealingTotal).toBe(expectedNonDoubled)

    // Context signals must be populated
    expect(['ahead', 'even', 'behind']).toContain(profile.context.economyState)
    expect(profile.context.focusPressure).toBeGreaterThanOrEqual(0.5)
    expect(profile.context.laneOpponents.length).toBeGreaterThan(0)
  })

  it('reconstructs pre-mitigation + lethal damage to defeat the armor-mitigation paradox', () => {
    const match = createMatch()
    const catalog = createCatalog()
    // Player took 14k post-mitigation Spirit and 12k post-mitigation Bullet,
    // BUT mitigated 22k Bullet damage (so raw Bullet incoming was 34k vs 14k Spirit!)
    // plus lethal damage was overwhelmingly Bullet weapon shots.
    match.damageMatrix = [
      {
        dealerSlot: 7,
        sources: [
          {
            statType: 0,
            sourceName: 'Ability',
            targets: [
              {
                targetSlot: 1,
                finalValue: 14000,
                laneValue: 1000,
                midValue: 4000,
                lateValue: 9000,
              },
            ],
          },
          {
            statType: 0,
            sourceName: 'Bullet',
            targets: [
              {
                targetSlot: 1,
                finalValue: 12000,
                laneValue: 6000,
                midValue: 4000,
                lateValue: 2000,
              },
            ],
          },
          {
            statType: 3,
            sourceName: 'Bullet',
            targets: [
              {
                targetSlot: 1,
                finalValue: 22000,
                laneValue: 1000,
                midValue: 8000,
                lateValue: 13000,
              },
            ],
          },
          {
            statType: 4,
            sourceName: 'citadel_weapon_hornet_set',
            targets: [
              { targetSlot: 1, finalValue: 4500 },
            ],
          },
          {
            statType: 4,
            sourceName: 'citadel_ability_hornet_snipe',
            targets: [
              { targetSlot: 1, finalValue: 1000 },
            ],
          },
        ],
      },
    ]

    const profile = buildThreatProfile(match, match.players[0]!, catalog)

    expect(profile.incomingDamage.preMitigation?.bullet).toBe(34000)
    expect(profile.incomingDamage.preMitigation?.spirit).toBe(14000)
    expect(profile.incomingDamage.mitigated?.bullet).toBe(22000)
    expect(profile.incomingDamage.bulletPct).toBeGreaterThan(70)
    expect(profile.severities.bulletThreat).toBe('high')
    // Phase-sliced 0-9m lane threat reflects 7k Bullet vs 1k Spirit on lane (NOT late-game Spirit!)
    expect(profile.context.laneThreat.bulletPct).toBeGreaterThanOrEqual(85)
    expect(profile.incomingDamage.byPhase?.lane.bulletPct).toBeGreaterThanOrEqual(85)
  })

  it('accounts for heal_prevented + combat regen + ally anti-heal coverage and normalizes CC by duration', () => {
    const match = createMatch()
    match.durationS = 900 // Short 15-minute match
    // Add an ally holding Healbane (40% anti-heal)
    const catalog = createCatalog()
    catalog.items[102] = {
      id: 102,
      className: 'upgrade_healbane',
      name: 'Healbane',
      slotType: 'vitality',
      tier: 2,
      cost: 1600,
      isActive: false,
      shopable: true,
      image: '',
      shopImage: '',
      summary: '',
      componentClasses: [],
    }
    match.players.push({
      ...match.players[0]!,
      accountId: 11,
      personaName: 'AllySupport',
      playerSlot: 2,
      items: [
        { itemId: 102, gameTimeS: 400, soldTimeS: 0 },
      ],
    })

    match.damageMatrix = [
      {
        dealerSlot: 7,
        sources: [
          {
            statType: 1,
            sourceName: 'upgrade_damage_recycler',
            targets: [
              { targetSlot: 7, finalValue: 15000 },
            ],
          },
          {
            statType: 5,
            sourceName: 'upgrade_endurance',
            targets: [
              { targetSlot: 7, finalValue: 5000 },
            ],
          },
          {
            statType: 5,
            sourceName: 'base_stat_regen',
            targets: [
              { targetSlot: 7, finalValue: 9999 },
            ],
          },
          {
            statType: 6,
            sourceName: 'Citadel_Graph_CrowdControl_Stun',
            targets: [
              { targetSlot: 1, finalValue: 18000 },
            ],
          },
        ],
      },
      {
        dealerSlot: 2,
        sources: [
          {
            statType: 2,
            sourceName: 'upgrade_healbane',
            targets: [
              { targetSlot: 7, finalValue: 12000 },
            ],
          },
        ],
      },
    ]

    const profile = buildThreatProfile(match, match.players[0]!, catalog)

    // Total effective sustain = 15k direct + 5k combat regen + 12k prevented = 32k (excludes base_stat_regen!)
    expect(profile.enemyHealingDetails?.directHealing).toBe(15000)
    expect(profile.enemyHealingDetails?.combatRegen).toBe(5000)
    expect(profile.enemyHealingDetails?.healPrevented).toBe(12000)
    expect(profile.enemyHealingTotal).toBe(32000)
    expect(profile.enemyHealingDetails?.allyAntiHealItemCount).toBe(1)
    expect(profile.enemyHealingDetails?.allyAntiHealCoveragePct).toBe(40)

    // 18s of hard CC in a 15-minute game = 1.2 s/min -> high CC threat!
    expect(profile.enemyCcSeconds.hardCcPerMin).toBe(1.2)
    expect(profile.severities.ccThreat).toBe('high')
    // Player Combat EHP & multiplicative enemy resists are populated
    expect(profile.playerCombatEhp?.weightedEhp).toBeGreaterThan(0)
    expect(profile.enemyDefenses.avgBulletResistPct).toBeGreaterThan(0)
  })

  it('computes focusPressure from pre-mitigation damage so tanky armored players are not under-counted', () => {
    const match = createMatch()
    const catalog = createCatalog()
    // Add an ally in slot 2
    match.players.push({
      ...match.players[0]!,
      accountId: 11,
      personaName: 'AllyGlassCannon',
      playerSlot: 2,
    })
    // Target (slot 1) took 15k post + 25k mitigated = 40k pre-mitigation; Ally (slot 2) took 20k post + 0 mitigated = 20k
    // Team avg pre-mitigation = 30k -> target focusPressure = 40k / 30k = 1.33x (NOT 15k / 17.5k = 0.86x!)
    match.damageMatrix = [
      {
        dealerSlot: 7,
        sources: [
          {
            statType: 0,
            sourceName: 'Bullet',
            targets: [
              { targetSlot: 1, finalValue: 15000 },
              { targetSlot: 2, finalValue: 20000 },
            ],
          },
          {
            statType: 3,
            sourceName: 'Bullet',
            targets: [
              { targetSlot: 1, finalValue: 25000 },
            ],
          },
        ],
      },
    ]

    const profile = buildThreatProfile(match, match.players[0]!, catalog)
    expect(profile.context.focusPressure).toBeGreaterThanOrEqual(1.3)
  })
})
