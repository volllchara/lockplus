import type {
  CatalogHero,
  DeadlockCatalog,
  HeroRoleBenchmark,
  MatchPlayer,
  MatchPlayerStatSnapshot,
  NormalizedMatch,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { computeMatchPlayerRatings, mapScoreToGrade } from '../../shared/analyzer/match-ratings'
import { computeMad, computeRobustZ } from '../../shared/utils/math'

function makeSnapshot(timeStampS: number, netWorth: number, overrides: Partial<MatchPlayerStatSnapshot> = {}): MatchPlayerStatSnapshot {
  return {
    timeStampS,
    netWorth,
    level: 10,
    kills: 2,
    deaths: 2,
    assists: 4,
    creepKills: 50,
    neutralKills: 10,
    possibleCreeps: 70,
    denies: 4,
    playerDamage: 12000,
    playerDamageTaken: 14000,
    creepDamage: 8000,
    neutralDamage: 4000,
    bossDamage: 3000,
    playerHealing: 4000,
    selfHealing: 3000,
    teammateHealing: 1000,
    healPrevented: 600,
    healLost: 0,
    damageMitigated: 3500,
    damageAbsorbed: 500,
    playerBarriering: 500,
    maxHealth: 2200,
    shotsHit: 200,
    shotsMissed: 200,
    heroBulletsHit: 120,
    heroBulletsHitCrit: 20,
    goldLaneCreep: 7000,
    goldLaneCreepOrbs: 2000,
    goldNeutralCreep: 3000,
    goldPlayer: 2000,
    goldAssists: 1000,
    goldPlayerIncludesAssists: true,
    goldBoss: 1000,
    goldTreasure: 500,
    goldBreakable: 500,
    goldDenied: 300,
    goldDeathLoss: 400,
    goldTeamBonus: 300,
    ...overrides,
  }
}

function makeHero(id: number, overrides: Partial<CatalogHero> = {}): CatalogHero {
  return {
    id,
    className: `hero_${id}`,
    name: `Hero ${id}`,
    heroType: 'marksman',
    cardImage: '',
    smallImage: '',
    verticalImage: '',
    backgroundImage: '',
    nameSvg: null,
    accentColor: null,
    costBonuses: { weapon: [], vitality: [], spirit: [] },
    kit: {
      baseMaxHealth: 580,
      baseBulletResist: 0,
      baseSpiritResist: 0,
      baseMoveSpeed: 7,
      baseStamina: 3,
      signatureAbilityIds: [],
      hasHighSustainKit: false,
      hasHighMobilityOrChannelKit: false,
      hasHardCcKit: false,
    },
    ...overrides,
  }
}

function makePlayer(slot: number, team: 0 | 1, lane: number, overrides: Partial<MatchPlayer> = {}): MatchPlayer {
  const nw = overrides.netWorth ?? 30000
  const nw9m = Math.round(nw * 0.28)
  return {
    accountId: 1000 + slot,
    personaName: `Player ${slot}`,
    avatarUrl: null,
    playerSlot: slot,
    team,
    heroId: slot,
    kills: 6,
    deaths: 5,
    assists: 8,
    netWorth: nw,
    lastHits: 120,
    denies: 6,
    assignedLane: lane,
    level: 20,
    rankBadge: 71,
    items: [],
    statSnapshots: [
      makeSnapshot(0, 0),
      makeSnapshot(540, nw9m, { denies: 4 }),
      makeSnapshot(1800, nw, { goldDeathLoss: 500 }),
    ],
    deathDetails: [
      {
        gameTimeS: 400,
        timeToKillS: 7,
        killerSlot: team === 0
          ? 7
          : 1,
        deathDurationS: 20,
        deathPos: { x: 0, y: 0, z: 0 },
      },
      {
        gameTimeS: 900,
        timeToKillS: 7,
        killerSlot: team === 0
          ? 7
          : 1,
        deathDurationS: 30,
        deathPos: { x: 0, y: 0, z: 0 },
      },
      {
        gameTimeS: 1300,
        timeToKillS: 8,
        killerSlot: team === 0
          ? 7
          : 1,
        deathDurationS: 45,
        deathPos: { x: 0, y: 0, z: 0 },
      },
    ],
    buffs: [
      {
        type: 'statue_buff',
        count: 4,
        isPermanent: true,
        totalStatValue: 8,
      },
    ],
    customStats: {
      unspentGoldMinutes: 30 * 1700,
      unspentApMinutes: 30,
      parrySuccess: 1,
      parryMiss: 0,
      heroHitRatePct: 42,
      headshotRatePct: 16,
    },
    totals: {
      playerDamage: 28000,
      playerDamageTaken: 26000,
      playerHealing: 6000,
      selfHealing: 4500,
      teammateHealing: 1500,
      healPrevented: 1200,
      damageMitigated: 5000,
      damageAbsorbed: 1000,
      playerBarriering: 800,
      bossDamage: 6500,
      weaponPower: 50,
      techPower: 30,
      bulletKills: 4,
      abilityKills: 2,
      meleeKills: 0,
    },
    ...overrides,
  }
}

function makeBaseCatalog(): DeadlockCatalog {
  const heroes: Record<number, CatalogHero> = {}
  for (let i = 1; i <= 12; i++)
    heroes[i] = makeHero(i)
  return {
    heroes,
    items: {},
    ranks: {},
    lanes: {
      1: { index: 1, name: 'Yellow', cssClass: 'yellow' },
      4: { index: 4, name: 'Blue', cssClass: 'blue' },
      6: { index: 6, name: 'Green', cssClass: 'green' },
    },
  }
}

function makeBalancedMatch(): NormalizedMatch {
  const lanes = [1, 1, 4, 4, 6, 6]
  const players: MatchPlayer[] = []
  for (let i = 0; i < 6; i++) {
    players.push(makePlayer(i + 1, 0, lanes[i]!))
    players.push(makePlayer(i + 7, 1, lanes[i]!))
  }
  return {
    matchId: 1001,
    durationS: 1800,
    startTime: 1735000000,
    winningTeam: 0,
    gameMode: 1,
    matchMode: 4,
    averageBadge: 71,
    unlockedSlotsByTeam: [12, 11],
    objectives: [],
    midBoss: [],
    players,
    damageMatrix: [],
  }
}

describe('robust math & rating scale', () => {
  it('prevents MAD = 0 explosion on sparse zero-heavy distributions', () => {
    const sparse = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]
    expect(computeMad(sparse)).toBe(0)
    // With semantic minScale = 25, a tiny value of 1 should not explode to +3 sigma
    const z = computeRobustZ(1, sparse, 25)
    expect(z).toBeGreaterThan(0)
    expect(z).toBeLessThan(0.1)
  })

  it('maps boundary scores cleanly to S+..F grades', () => {
    expect(mapScoreToGrade(92)).toBe('S+')
    expect(mapScoreToGrade(85)).toBe('S')
    expect(mapScoreToGrade(56)).toBe('B')
    expect(mapScoreToGrade(43)).toBe('C')
    expect(mapScoreToGrade(20)).toBe('F')
  })
})

describe('computeMatchPlayerRatings', () => {
  it('produces zero false ruiners in an even match', () => {
    const match = makeBalancedMatch()
    const res = computeMatchPlayerRatings({
      match,
      catalog: makeBaseCatalog(),
    })

    expect(res.ratings).toHaveLength(12)
    expect(res.ruinerAccountIds).toEqual([])
    for (const r of res.ratings) {
      expect(r.score).toBeGreaterThanOrEqual(50)
      expect(r.score).toBeLessThanOrEqual(62)
      expect(r.isRuiner).toBe(false)
    }
  })

  it('awards MVP to winning carry and SVP to losing standout via team de-biasing', () => {
    const match = makeBalancedMatch()
    // Star carry on winning team (slot 1)
    const star = match.players.find(p => p.playerSlot === 1)!
    star.kills = 18
    star.deaths = 1
    star.assists = 12
    star.netWorth = 46000
    star.statSnapshots = [
      makeSnapshot(0, 0),
      makeSnapshot(540, 11500, { denies: 10 }),
      makeSnapshot(1800, 46000, { goldDeathLoss: 100 }),
    ]
    star.deathDetails = [
      {
        gameTimeS: 1000,
        timeToKillS: 10,
        killerSlot: 7,
        deathDurationS: 20,
        deathPos: { x: 0, y: 0, z: 0 },
      },
    ]
    star.totals = { ...star.totals, playerDamage: 56000, bossDamage: 16000 }

    // Standout player on losing team (slot 7)
    const svp = match.players.find(p => p.playerSlot === 7)!
    svp.kills = 14
    svp.deaths = 2
    svp.assists = 11
    svp.netWorth = 41000
    svp.statSnapshots = [
      makeSnapshot(0, 0),
      makeSnapshot(540, 10800, { denies: 9 }),
      makeSnapshot(1800, 41000, { goldDeathLoss: 200 }),
    ]
    svp.deathDetails = [
      {
        gameTimeS: 1100,
        timeToKillS: 9,
        killerSlot: 1,
        deathDurationS: 25,
        deathPos: { x: 0, y: 0, z: 0 },
      },
    ]
    svp.totals = { ...svp.totals, playerDamage: 49000, bossDamage: 13000 }

    const res = computeMatchPlayerRatings({
      match,
      catalog: makeBaseCatalog(),
    })
    expect(res.mvpAccountId).toBe(star.accountId)
    expect(res.svpAccountId).toBe(svp.accountId)

    const starRating = res.ratings.find(r => r.accountId === star.accountId)!
    const svpRating = res.ratings.find(r => r.accountId === svp.accountId)!
    expect(starRating.score).toBeGreaterThanOrEqual(79)
    expect(starRating.verdicts).toContain('mvp')
    expect(svpRating.score).toBeGreaterThanOrEqual(69)
    expect(svpRating.verdicts).toContain('svp')
  })

  it('fairly rewards high-CC healer support despite modest kills and farm', () => {
    const match = makeBalancedMatch()
    const catalog = makeBaseCatalog()
    catalog.heroes[2] = makeHero(2, {
      heroType: 'healer',
      kit: {
        baseMaxHealth: 660,
        baseBulletResist: 0,
        baseSpiritResist: 0,
        baseMoveSpeed: 7,
        baseStamina: 3,
        signatureAbilityIds: [],
        hasHighSustainKit: true,
        hasHighMobilityOrChannelKit: false,
        hasHardCcKit: true,
      },
    })

    const sup = match.players.find(p => p.playerSlot === 2)!
    sup.kills = 2
    sup.deaths = 2
    sup.assists = 22
    sup.netWorth = 27000
    sup.deathDetails = [
      {
        gameTimeS: 800,
        timeToKillS: 11,
        killerSlot: 8,
        deathDurationS: 22,
        deathPos: { x: 0, y: 0, z: 0 },
      },
    ]
    sup.totals = {
      ...sup.totals,
      playerDamage: 20000,
      teammateHealing: 22000,
      playerBarriering: 8000,
      damageMitigated: 14000,
      healPrevented: 6000,
    }
    match.damageMatrix = [
      {
        dealerSlot: 2,
        sources: [
          {
            statType: 6,
            sourceName: 'Citadel_Graph_CrowdControl_Stun',
            targets: [
              { targetSlot: 7, finalValue: 48000 },
              { targetSlot: 8, finalValue: 42000 },
            ],
          },
        ],
      },
    ]

    const res = computeMatchPlayerRatings({ match, catalog })
    const supRating = res.ratings.find(r => r.accountId === sup.accountId)!
    expect(supRating.roleProfile).toBe('support')
    expect(supRating.metrics.hardCcSeconds).toBe(90)
    expect(supRating.score).toBeGreaterThanOrEqual(65)
    expect(supRating.isRuiner).toBe(false)
  })

  it('detects confirmed ruiner with numerical ruinReasons and rejects uniform team stomps', () => {
    const match = makeBalancedMatch()
    const feeder = match.players.find(p => p.playerSlot === 12)!
    feeder.kills = 0
    feeder.deaths = 14
    feeder.assists = 1
    feeder.netWorth = 16000
    feeder.statSnapshots = [
      makeSnapshot(0, 0),
      makeSnapshot(540, 5200, { denies: 0 }),
      makeSnapshot(1800, 16000, { goldDeathLoss: 3200 }),
    ]
    feeder.deathDetails = Array.from({ length: 10 }, (_, idx) => ({
      gameTimeS: idx < 3
        ? 180 + idx * 120
        : 1250 + idx * 50,
      timeToKillS: 2.1,
      killerSlot: 1,
      deathDurationS: 45,
      deathPos: { x: 0, y: -6000, z: 0 },
    }))
    feeder.totals = {
      ...feeder.totals,
      playerDamage: 6000,
      bossDamage: 200,
      teammateHealing: 0,
      playerBarriering: 0,
      damageMitigated: 800,
      healPrevented: 0,
    }

    const res = computeMatchPlayerRatings({
      match,
      catalog: makeBaseCatalog(),
    })
    const feederRating = res.ratings.find(r => r.accountId === feeder.accountId)!
    expect(feederRating.isRuiner).toBe(true)
    expect(feederRating.verdicts).toContain('ruiner')
    expect(feederRating.ruinReasons.length).toBeGreaterThanOrEqual(2)
    expect(res.ruinerAccountIds).toContain(feeder.accountId)

    // Uniform stomp: everyone on team 1 plays equally poorly -> teamMedianDelta ~ 0 -> NO ruiner
    const stomp = makeBalancedMatch()
    for (const p of stomp.players) {
      if (p.team === 1) {
        p.kills = 1
        p.deaths = 10
        p.assists = 1
        p.netWorth = 17000
        p.totals = { ...p.totals, playerDamage: 9000, bossDamage: 500 }
      }
    }
    const stompRes = computeMatchPlayerRatings({
      match: stomp,
      catalog: makeBaseCatalog(),
    })
    expect(stompRes.ruinerAccountIds).toEqual([])
  })

  it('distinguishes primary leaver from safe-to-leave teammates', () => {
    const match = makeBalancedMatch()
    match.players.find(p => p.playerSlot === 8)!.abandonMatchTimeS = 300
    match.players.find(p => p.playerSlot === 9)!.abandonMatchTimeS = 420 // > 300 + 60s -> safe to leave

    const res = computeMatchPlayerRatings({
      match,
      catalog: makeBaseCatalog(),
    })
    const primary = res.ratings.find(r => r.accountId === 1008)!
    const secondary = res.ratings.find(r => r.accountId === 1009)!

    expect(primary.verdicts).toContain('leaver')
    expect(primary.isRuiner).toBe(true)
    expect(primary.ruinReasons[0]).toContain('5:00')

    expect(secondary.verdicts).toContain('left_safe')
    expect(secondary.verdicts).not.toContain('leaver')
    expect(secondary.isRuiner).toBe(false)
  })

  it('uses hero benchmarks when provided and disables laning/objectives in Street Brawl', () => {
    const match = makeBalancedMatch()
    match.gameMode = 4
    const benchmarks: Record<number, HeroRoleBenchmark> = {
      1: {
        heroId: 1,
        matches: 500,
        avgDurationS: 1800,
        netWorthPerMin: { avg: 750, std: 120 },
        playerDamagePerMin: { avg: 700, std: 160 },
        bossDamagePerMin: null,
        deathsPerMin: { avg: 0.28, std: 0.1 },
        damagePerSoul: { avg: 0.75, std: 0.2 },
        mitigatedPerMin: null,
        teammateHealingPerMin: null,
        healPreventedPerMin: null,
      },
    }

    const res = computeMatchPlayerRatings({
      match,
      catalog: makeBaseCatalog(),
      heroBenchmarks: benchmarks,
    })

    expect(res.usedHeroBenchmarks).toBe(true)
    const p1 = res.ratings.find(r => r.accountId === 1001)!
    expect(p1.pillars.laning).toBeNull()
    expect(p1.pillars.objectives).toBeNull()
    expect(p1.pillars.combat).not.toBeNull()
    expect(p1.score).toBeGreaterThan(60)
  })

  it('compares laneDiffAt9m against enemy effectiveLane when an enemy swaps lanes before 9:00', () => {
    const match = makeBalancedMatch()
    const enemy7 = match.players.find(p => p.playerSlot === 7)!
    const enemy8 = match.players.find(p => p.playerSlot === 8)!
    const enemy9 = match.players.find(p => p.playerSlot === 9)!

    enemy7.statSnapshots![1]!.netWorth = 12000
    enemy8.statSnapshots![1]!.netWorth = 8400
    enemy9.statSnapshots![1]!.netWorth = 7400

    match.damageMatrix = [
      {
        dealerSlot: 1,
        sources: [
          {
            sourceName: 'Bullet',
            statType: 0,
            targets: [
              { targetSlot: 8, finalValue: 5000, laneValue: 5000 },
              { targetSlot: 9, finalValue: 2000, laneValue: 2000 },
            ],
          },
        ],
      },
      {
        dealerSlot: 7,
        sources: [
          {
            sourceName: 'Bullet',
            statType: 0,
            targets: [
              { targetSlot: 3, finalValue: 4000, laneValue: 4000 },
              { targetSlot: 4, finalValue: 3500, laneValue: 3500 },
            ],
          },
        ],
      },
      {
        dealerSlot: 9,
        sources: [
          {
            sourceName: 'Bullet',
            statType: 0,
            targets: [
              { targetSlot: 1, finalValue: 1800, laneValue: 1800 },
              { targetSlot: 2, finalValue: 3800, laneValue: 3800 },
            ],
          },
        ],
      },
    ]

    const res = computeMatchPlayerRatings({
      match,
      catalog: makeBaseCatalog(),
    })

    const p1 = res.ratings.find(r => r.accountId === 1001)!
    expect(p1.metrics.laneDiffAt9m).toBe(500)
  })

  it('classifies gun-carry healer as carry with chef flair, brawler as frontline, and marksman with defensive items as carry', () => {
    const match = makeBalancedMatch()
    const catalog = makeBaseCatalog()

    // Hero 1 (team 0, winner): healer hero (like Rem) who built 67% Weapon and dominated
    catalog.heroes[1] = makeHero(1, {
      name: 'Rem',
      heroType: 'healer',
      kit: {
        baseMaxHealth: 550,
        baseBulletResist: 0,
        baseSpiritResist: 0,
        baseMoveSpeed: 7,
        baseStamina: 3,
        signatureAbilityIds: [],
        hasHighSustainKit: true,
        hasHighMobilityOrChannelKit: false,
        hasHardCcKit: true,
      },
    })
    // Hero 2 (team 0): brawler with self-sustain + hard CC + 40% vitality (like Abrams)
    catalog.heroes[2] = makeHero(2, {
      name: 'Abrams',
      heroType: 'brawler',
      kit: {
        baseMaxHealth: 750,
        baseBulletResist: 0,
        baseSpiritResist: 0,
        baseMoveSpeed: 7,
        baseStamina: 3,
        signatureAbilityIds: [],
        hasHighSustainKit: true,
        hasHighMobilityOrChannelKit: false,
        hasHardCcKit: true,
      },
    })
    // Hero 7 (team 1, loser): marksman with 45% vitality
    catalog.heroes[7] = makeHero(7, { name: 'Vindicta', heroType: 'marksman' })
    // Hero 8 (team 1, loser): healer who went melee build and lost badly
    catalog.heroes[8] = makeHero(8, { name: 'MeleeRem', heroType: 'healer' })

    catalog.items = {
      101: {
        id: 101,
        className: 'upgrade_glass_cannon',
        name: 'Glass Cannon',
        slotType: 'weapon',
        tier: 4,
        cost: 6400,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
      102: {
        id: 102,
        className: 'upgrade_lucky_shot',
        name: 'Lucky Shot',
        slotType: 'weapon',
        tier: 4,
        cost: 6400,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
      103: {
        id: 103,
        className: 'upgrade_juggernaut',
        name: 'Juggernaut',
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
      104: {
        id: 104,
        className: 'upgrade_vitality_mid',
        name: 'Battle Vest',
        slotType: 'vitality',
        tier: 2,
        cost: 1600,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
      105: {
        id: 105,
        className: 'upgrade_spirit_t3',
        name: 'Spirit Item',
        slotType: 'spirit',
        tier: 3,
        cost: 3200,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
      106: {
        id: 106,
        className: 'upgrade_melee_charge',
        name: 'Melee Charge',
        slotType: 'weapon',
        tier: 2,
        cost: 1600,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
      107: {
        id: 107,
        className: 'upgrade_lifestrike',
        name: 'Lifestrike',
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
    }

    const gunRem = match.players.find(p => p.playerSlot === 1)!
    gunRem.kills = 14
    gunRem.deaths = 2
    gunRem.netWorth = 46000
    gunRem.totals = {
      ...gunRem.totals,
      playerDamage: 48000,
      bossDamage: 14000,
      teammateHealing: 1500,
    }
    gunRem.items = [
      { itemId: 101, gameTimeS: 900, soldTimeS: 0 },
      { itemId: 102, gameTimeS: 1200, soldTimeS: 0 },
      { itemId: 103, gameTimeS: 1400, soldTimeS: 0 },
    ] // 12800 weapon (66.7%) / 6400 vitality (33.3%)

    const abrams = match.players.find(p => p.playerSlot === 2)!
    abrams.items = [
      { itemId: 103, gameTimeS: 1000, soldTimeS: 0 },
      { itemId: 105, gameTimeS: 800, soldTimeS: 0 },
      { itemId: 101, gameTimeS: 1300, soldTimeS: 0 },
    ] // 40% vitality brawler

    const vindicta = match.players.find(p => p.playerSlot === 7)!
    vindicta.items = [
      { itemId: 103, gameTimeS: 1000, soldTimeS: 0 },
      { itemId: 104, gameTimeS: 600, soldTimeS: 0 },
      { itemId: 101, gameTimeS: 1200, soldTimeS: 0 },
      { itemId: 105, gameTimeS: 900, soldTimeS: 0 },
    ] // 8000/17600 = 45.5% vitality marksman

    const meleeRem = match.players.find(p => p.playerSlot === 8)!
    meleeRem.kills = 1
    meleeRem.deaths = 9
    meleeRem.netWorth = 21000
    meleeRem.totals = { ...meleeRem.totals, playerDamage: 11000 }
    meleeRem.items = [
      { itemId: 106, gameTimeS: 500, soldTimeS: 0 },
      { itemId: 107, gameTimeS: 900, soldTimeS: 0 },
      { itemId: 103, gameTimeS: 1300, soldTimeS: 0 },
    ] // 11200 total, 2 melee items, lost badly

    const res = computeMatchPlayerRatings({ match, catalog })
    const rGunRem = res.ratings.find(r => r.accountId === 1001)!
    const rAbrams = res.ratings.find(r => r.accountId === 1002)!
    const rVindicta = res.ratings.find(r => r.accountId === 1007)!
    const rMeleeRem = res.ratings.find(r => r.accountId === 1008)!

    expect(rGunRem.roleProfile).toBe('carry')
    expect(rGunRem.offMetaFlair?.kind).toBe('chef')
    expect(rGunRem.offMetaFlair?.archetype).toBe('weapon')
    expect(rGunRem.offMetaFlair?.label).toBe('Шеф-повар')

    expect(rAbrams.roleProfile).toBe('frontline')
    expect(rAbrams.offMetaFlair).toBeNull()

    expect(rVindicta.roleProfile).toBe('carry')

    expect(rMeleeRem.offMetaFlair?.kind).toBe('experimental')
    expect(rMeleeRem.offMetaFlair?.archetype).toBe('melee')
    expect(rMeleeRem.offMetaFlair?.label).toBe('Эксперимент')
  })

  it('clips post-match respawn duration so throne-fight deaths do not inflate deadTimeS', () => {
    const match = makeBalancedMatch()
    match.durationS = 1800
    const p = match.players.find(pl => pl.playerSlot === 12)!
    p.deaths = 1
    p.deathDetails = [
      {
        gameTimeS: 1790,
        timeToKillS: 4,
        killerSlot: 1,
        deathDurationS: 65,
        deathPos: { x: 0, y: 0, z: 0 },
      },
    ]

    const res = computeMatchPlayerRatings({
      match,
      catalog: makeBaseCatalog(),
    })
    const rating = res.ratings.find(r => r.accountId === p.accountId)!
    expect(rating.metrics.deadTimeS).toBe(10)
    expect(rating.metrics.deadTimeSharePct).toBe(0.6)
  })

  it('flags severe losing outlier with weighted point attribution and avoids false positives with 2 smurf teammates', () => {
    const match = makeBalancedMatch()
    // Single clear carry outlier (Drifter-like): decent assists/KP, severe deaths & economy lag
    const outlier = match.players.find(p => p.playerSlot === 12)!
    outlier.kills = 2
    outlier.deaths = 14
    outlier.assists = 15
    outlier.netWorth = 21000
    outlier.statSnapshots = [
      makeSnapshot(0, 0),
      makeSnapshot(540, 8100, { denies: 0 }),
      makeSnapshot(1800, 21000, { goldDeathLoss: 800 }),
    ]
    outlier.deathDetails = Array.from({ length: 14 }, (_, idx) => ({
      gameTimeS: idx < 3
        ? 180 + idx * 120
        : 700 + idx * 75,
      timeToKillS: 4,
      killerSlot: 1,
      deathDurationS: 35,
      deathPos: { x: 0, y: 0, z: 0 },
    }))
    outlier.totals = {
      ...outlier.totals,
      playerDamage: 14000,
      bossDamage: 2200,
    }

    const res = computeMatchPlayerRatings({
      match,
      catalog: makeBaseCatalog(),
    })
    const outlierRating = res.ratings.find(r => r.accountId === outlier.accountId)!
    expect(outlierRating.isRuiner).toBe(true)
    expect(outlierRating.ruinReasons.length).toBeGreaterThanOrEqual(2)
    expect(outlierRating.ruinReasons.some(r => r.includes('б.'))).toBe(true)
    // Should NOT blame good KP when damage was the negative sub-metric
    expect(outlierRating.ruinReasons.every(r => !r.includes('% KP'))).toBe(true)

    // Two smurfs + four equally mediocre teammates on losing team -> team median stays near the 4 mediocre players -> 0 false positives
    const smurfMatch = makeBalancedMatch()
    for (const p of smurfMatch.players) {
      if (p.team !== 1)
        continue
      if (p.playerSlot === 7 || p.playerSlot === 8) {
        p.kills = 18
        p.deaths = 1
        p.assists = 12
        p.netWorth = 46000
        p.totals = { ...p.totals, playerDamage: 52000, bossDamage: 12000 }
      }
      else {
        p.kills = 3
        p.deaths = 8
        p.assists = 6
        p.netWorth = 24000
        p.totals = { ...p.totals, playerDamage: 18000, bossDamage: 2500 }
      }
    }
    const smurfRes = computeMatchPlayerRatings({
      match: smurfMatch,
      catalog: makeBaseCatalog(),
    })
    expect(smurfRes.ruinerAccountIds).toEqual([])
  })

  it('guards short matches, final-60s abandon buffer, winning-team low_impact, max-2 non-leaver cap, and accurate deficit reasons', () => {
    // 1. Short match (< 540s) disables laning pillar
    const shortMatch = makeBalancedMatch()
    shortMatch.durationS = 420
    const shortRes = computeMatchPlayerRatings({
      match: shortMatch,
      catalog: makeBaseCatalog(),
    })
    for (const r of shortRes.ratings)
      expect(r.pillars.laning).toBeNull()

    // 2. Abandon inside final 60s buffer does NOT flag as leaver
    const lateDcMatch = makeBalancedMatch()
    lateDcMatch.players.find(p => p.playerSlot === 10)!.abandonMatchTimeS = 1760 // 1800 - 40s
    const lateDcRes = computeMatchPlayerRatings({
      match: lateDcMatch,
      catalog: makeBaseCatalog(),
    })
    const lateDc = lateDcRes.ratings.find(r => r.accountId === 1010)!
    expect(lateDc.verdicts).not.toContain('leaver')
    expect(lateDc.isRuiner).toBe(false)

    // 3. Winning-team extreme outlier (score <= 34, delta <= -14) is flagged and does NOT falsely blame souls/min when nwZ >= -0.5
    const winPassengerMatch = makeBalancedMatch()
    const winCatalog = makeBaseCatalog()
    winCatalog.items = {
      501: {
        id: 501,
        className: 'upgrade_churn_t4',
        name: 'Churn Item',
        slotType: 'weapon',
        tier: 4,
        cost: 6400,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
    }
    const passenger = winPassengerMatch.players.find(p => p.playerSlot === 6)!
    passenger.kills = 0
    passenger.deaths = 15
    passenger.assists = 0
    passenger.netWorth = 28200 // Slightly below median (30000) so nwZ >= -0.5
    passenger.buffs = []
    passenger.items = [
      {
        itemId: 501,
        gameTimeS: 600,
        soldTimeS: 900,
        isUpgraded: false,
      },
      {
        itemId: 501,
        gameTimeS: 950,
        soldTimeS: 1200,
        isUpgraded: false,
      },
    ] // 6400 lost souls on item churn
    passenger.customStats = {
      ...passenger.customStats!,
      unspentGoldMinutes: 30 * 5200, // Extreme unspent gold drives economy deficit instead of nwZ
    }
    passenger.statSnapshots = [
      makeSnapshot(0, 0),
      makeSnapshot(540, 8400, { denies: 4 }),
      makeSnapshot(1800, 28200, { goldDeathLoss: 2800 }),
    ]
    passenger.deathDetails = Array.from({ length: 12 }, (_, idx) => ({
      gameTimeS: 600 + idx * 95,
      timeToKillS: 1.8,
      killerSlot: 7,
      deathDurationS: 45,
      deathPos: { x: 0, y: 0, z: 0 },
    }))
    passenger.totals = {
      ...passenger.totals,
      playerDamage: 4000,
      bossDamage: 6500,
      teammateHealing: 0,
      playerBarriering: 0,
      damageMitigated: 500,
      healPrevented: 0,
    }
    const winPassengerRes = computeMatchPlayerRatings({
      match: winPassengerMatch,
      catalog: winCatalog,
    })
    const passengerRating = winPassengerRes.ratings.find(r => r.accountId === passenger.accountId)!
    expect(passengerRating.verdicts).toContain('ruiner')
    expect(passengerRating.isRuiner).toBe(true)
    expect(passengerRating.score).toBeLessThanOrEqual(34)
    expect(passengerRating.ruinReasons.every(r => !r.includes('душ/мин'))).toBe(true)
    expect(passengerRating.ruinReasons.some(r => r.includes('недотрат'))).toBe(true)
    expect(passengerRating.ruinReasons.some(r => r.includes('перепродаж'))).toBe(true)
  })

  it('distinguishes primary leaver (5s window) from safe-to-leave teammate, caps passive AFK survival, and tags Spirit mystic carry', () => {
    const match = makeBalancedMatch()
    const catalog = makeBaseCatalog()
    // Hero 1 is a Spirit mystic carry (should be 'carry', not 'balanced')
    catalog.heroes[1] = makeHero(1, { name: 'Pocket', heroType: 'mystic' })
    catalog.items = {
      201: {
        id: 201,
        className: 'upgrade_boundless_spirit',
        name: 'Boundless Spirit',
        slotType: 'spirit',
        tier: 4,
        cost: 6400,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
    }

    const mysticCarry = match.players.find(p => p.playerSlot === 1)!
    mysticCarry.items = [
      { itemId: 201, gameTimeS: 1000, soldTimeS: 0 },
    ]

    // Primary leaver abandons at 600s; teammate leaves safely at 630s (>5s after first abandon)
    const primaryLeaver = match.players.find(p => p.playerSlot === 7)!
    primaryLeaver.abandonMatchTimeS = 600
    primaryLeaver.deaths = 0
    primaryLeaver.kills = 0
    primaryLeaver.assists = 0
    primaryLeaver.totals = { ...primaryLeaver.totals, playerDamage: 1500 }

    const safeLeaver = match.players.find(p => p.playerSlot === 8)!
    safeLeaver.abandonMatchTimeS = 630

    // Passive 0-death AFK player sitting in base on winning team
    const afkPlayer = match.players.find(p => p.playerSlot === 6)!
    afkPlayer.kills = 0
    afkPlayer.deaths = 0
    afkPlayer.assists = 0
    afkPlayer.netWorth = 6000
    afkPlayer.totals = { ...afkPlayer.totals, playerDamage: 1500, bossDamage: 0 }

    const res = computeMatchPlayerRatings({ match, catalog })
    const rCarry = res.ratings.find(r => r.accountId === mysticCarry.accountId)!
    const rPrimary = res.ratings.find(r => r.accountId === primaryLeaver.accountId)!
    const rSafe = res.ratings.find(r => r.accountId === safeLeaver.accountId)!
    const rAfk = res.ratings.find(r => r.accountId === afkPlayer.accountId)!

    expect(rCarry.roleProfile).toBe('carry')
    expect(rPrimary.verdicts).toContain('leaver')
    expect(rPrimary.factors.every(f => f.pillar !== 'survival' || f.direction !== 'positive')).toBe(true)
    expect(rSafe.verdicts).toContain('left_safe')
    expect(rSafe.verdicts).not.toContain('leaver')
    expect(rAfk.pillars.survival).toBeLessThanOrEqual(58)
  })
})
