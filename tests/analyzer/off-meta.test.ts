import type {
  CatalogHero,
  CatalogItem,
  DeadlockCatalog,
  MatchPlayer,
  NormalizedMatch,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  buildOffMetaFlair,
  computePlayerOutgoingDamageMap,
  detectOffMetaBuild,
} from '../../shared/analyzer/off-meta'

function makeItem(
  id: number,
  className: string,
  slotType: CatalogItem['slotType'],
  cost: number,
): CatalogItem {
  return {
    id,
    className,
    name: className,
    slotType,
    tier: cost >= 6400
      ? 4
      : cost >= 3200
        ? 3
        : cost >= 1600
          ? 2
          : 1,
    cost,
    isActive: false,
    shopable: true,
    image: '',
    shopImage: '',
    summary: '',
    componentClasses: [],
  }
}

function makeHero(id: number, name: string, heroType: CatalogHero['heroType']): CatalogHero {
  return {
    id,
    className: `hero_${id}`,
    name,
    heroType,
    cardImage: '',
    smallImage: '',
    verticalImage: '',
    backgroundImage: '',
    nameSvg: null,
    accentColor: null,
    costBonuses: { weapon: [], vitality: [], spirit: [] },
  }
}

function makePlayer(overrides: Partial<MatchPlayer> = {}): MatchPlayer {
  return {
    accountId: 101,
    personaName: 'Tester',
    avatarUrl: null,
    playerSlot: 1,
    team: 0,
    heroId: 1,
    kills: 5,
    deaths: 3,
    assists: 4,
    netWorth: 24000,
    lastHits: 90,
    denies: 2,
    assignedLane: 1,
    level: 16,
    rankBadge: 71,
    items: [],
    totals: {
      playerDamage: 20000,
      playerDamageTaken: 18000,
      playerHealing: 2000,
      selfHealing: 1500,
      teammateHealing: 500,
      healPrevented: 0,
      damageMitigated: 2000,
      weaponPower: 50,
      techPower: 30,
      bulletKills: 3,
      abilityKills: 2,
      meleeKills: 0,
    },
    ...overrides,
  }
}

function makeCatalog(): DeadlockCatalog {
  return {
    heroes: {
      1: makeHero(1, 'Rem', 'healer'),
      2: makeHero(2, 'Abrams', 'brawler'),
      3: makeHero(3, 'Vindicta', 'marksman'),
    },
    items: {
      10: makeItem(10, 'upgrade_glass_cannon', 'weapon', 6400),
      11: makeItem(11, 'upgrade_lucky_shot', 'weapon', 6400),
      20: makeItem(20, 'upgrade_boundless_spirit', 'spirit', 6400),
      21: makeItem(21, 'upgrade_echo_shard', 'spirit', 6400),
      30: makeItem(30, 'upgrade_colossus', 'vitality', 6400),
      31: makeItem(31, 'upgrade_leech', 'vitality', 6400),
      40: makeItem(40, 'upgrade_melee_charge', 'weapon', 1600),
      41: makeItem(41, 'upgrade_lifestrike', 'vitality', 3200),
      42: makeItem(42, 'upgrade_spirit_strike', 'spirit', 1600),
      43: makeItem(43, 'upgrade_spirit_snatch', 'spirit', 3200),
      44: makeItem(44, 'upgrade_crushing_fists', 'weapon', 6400),
    },
    ranks: {},
    lanes: {},
  }
}

describe('computePlayerOutgoingDamageMap', () => {
  it('sums only hero-vs-enemy statType 0 Bullet/Ability/Melee damage', () => {
    const match: NormalizedMatch = {
      matchId: 1,
      durationS: 1200,
      startTime: 1735000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      players: [
        makePlayer({ playerSlot: 1, team: 0 }),
        makePlayer({ playerSlot: 2, team: 0, accountId: 102 }),
        makePlayer({ playerSlot: 7, team: 1, accountId: 107 }),
      ],
      damageMatrix: [
        {
          dealerSlot: 1,
          sources: [
            {
              sourceName: 'Bullet',
              statType: 0,
              targets: [
                { targetSlot: 7, finalValue: 8000 },
                { targetSlot: 2, finalValue: 9999 }, // Ally damage ignored
                { targetSlot: 99, finalValue: 5000 }, // Unknown slot ignored
              ],
            },
            {
              sourceName: 'Ability',
              statType: 0,
              targets: [
                { targetSlot: 7, finalValue: 3500 },
              ],
            },
            {
              sourceName: 'Melee',
              statType: 0,
              targets: [
                { targetSlot: 7, finalValue: 2500 },
              ],
            },
            {
              sourceName: 'Bullet',
              statType: 1, // Non-damage statType ignored
              targets: [
                { targetSlot: 7, finalValue: 4000 },
              ],
            },
          ],
        },
      ],
    }

    const map = computePlayerOutgoingDamageMap(match)
    expect(map.get(1)).toEqual({ bullet: 8000, spirit: 3500, melee: 2500 })
    expect(map.has(7)).toBe(false)
  })
})

describe('detectOffMetaBuild', () => {
  it('returns null when total shopable inventory is below 9600 souls', () => {
    const catalog = makeCatalog()
    const player = makePlayer({
      heroId: 1,
      items: [
        { itemId: 10, gameTimeS: 600, soldTimeS: 0 }, // 6400 < 9600
        { itemId: 11, gameTimeS: 700, soldTimeS: 900 }, // Sold item excluded
      ],
    })
    expect(detectOffMetaBuild({ player, catalog })).toBeNull()
  })

  it('detects weapon, spirit, and vitality off-meta builds using empirical share or healer fallback', () => {
    const catalog = makeCatalog()

    const gunHealer = makePlayer({
      heroId: 1,
      items: [
        { itemId: 10, gameTimeS: 600, soldTimeS: 0 },
        { itemId: 11, gameTimeS: 900, soldTimeS: 0 },
      ],
    })
    const gunRes = detectOffMetaBuild({
      player: gunHealer,
      catalog,
      outgoingDamage: { bullet: 14000, spirit: 4000, melee: 0 },
    })
    expect(gunRes?.archetype).toBe('weapon')
    expect(gunRes?.detail).toContain('Ган-билд на Rem')

    const spiritMarksman = makePlayer({
      heroId: 3,
      items: [
        { itemId: 20, gameTimeS: 600, soldTimeS: 0 },
        { itemId: 21, gameTimeS: 900, soldTimeS: 0 },
      ],
    })
    const spiritRes = detectOffMetaBuild({
      player: spiritMarksman,
      catalog,
      empiricalShare: { weapon: 0.68, vitality: 0.22, spirit: 0.1 },
      outgoingDamage: { bullet: 5000, spirit: 18000, melee: 0 },
    })
    expect(spiritRes?.archetype).toBe('spirit')
    expect(spiritRes?.metaSharePct).toBe(10)
    expect(spiritRes?.detail).toContain('при мете 10%')

    const tankMarksman = makePlayer({
      heroId: 3,
      items: [
        { itemId: 30, gameTimeS: 600, soldTimeS: 0 },
        { itemId: 31, gameTimeS: 900, soldTimeS: 0 },
      ],
    })
    const tankRes = detectOffMetaBuild({
      player: tankMarksman,
      catalog,
      empiricalShare: { weapon: 0.65, vitality: 0.14, spirit: 0.21 },
    })
    expect(tankRes?.archetype).toBe('vitality')
    expect(tankRes?.detail).toContain('Танк-билд на Vindicta')
  })

  it('detects melee off-meta on non-brawlers with proper Russian pluralization and ignores brawlers', () => {
    const catalog = makeCatalog()

    const melee5 = makePlayer({
      heroId: 1,
      items: [
        { itemId: 40, gameTimeS: 300, soldTimeS: 0 },
        { itemId: 41, gameTimeS: 500, soldTimeS: 0 },
        { itemId: 42, gameTimeS: 700, soldTimeS: 0 },
        { itemId: 43, gameTimeS: 900, soldTimeS: 0 },
        { itemId: 44, gameTimeS: 1200, soldTimeS: 0 },
      ],
    })
    const res5 = detectOffMetaBuild({ player: melee5, catalog })
    expect(res5?.archetype).toBe('melee')
    expect(res5?.detail).toContain('5 melee-слотов')

    const meleeDmg = makePlayer({
      heroId: 3,
      items: [
        { itemId: 41, gameTimeS: 500, soldTimeS: 0 },
        { itemId: 30, gameTimeS: 900, soldTimeS: 0 },
      ],
    })
    const resDmg = detectOffMetaBuild({
      player: meleeDmg,
      catalog,
      outgoingDamage: { bullet: 5000, spirit: 3000, melee: 6000 },
    })
    expect(resDmg?.archetype).toBe('melee')
    expect(resDmg?.detail).toContain('43% урона с руки')

    const brawler = makePlayer({
      heroId: 2,
      items: melee5.items,
    })
    expect(detectOffMetaBuild({ player: brawler, catalog })).toBeNull()
  })
})

describe('buildOffMetaFlair', () => {
  const sampleDetection = {
    archetype: 'weapon' as const,
    detail: 'Ган-билд на Rem (70% душ в Weapon)',
    metaSharePct: 12,
  }

  it('returns null when detection is null', () => {
    expect(buildOffMetaFlair(null, { won: true, score: 80 })).toBeNull()
  })

  it('classifies chef vs experimental with score and fallback K/D rules', () => {
    expect(buildOffMetaFlair(sampleDetection, { won: false, score: 62, isRuiner: false })?.kind).toBe('chef')
    expect(buildOffMetaFlair(sampleDetection, { won: true, score: 55, isRuiner: false })?.kind).toBe('chef')
    expect(buildOffMetaFlair(sampleDetection, { won: true, score: 70, isRuiner: true })?.kind).toBe('experimental')
    expect(buildOffMetaFlair(sampleDetection, { won: false, score: 48, isSvp: true })?.kind).toBe('chef')

    // Fallback path when score is omitted
    expect(buildOffMetaFlair(sampleDetection, { won: true, kills: 6, deaths: 6 })?.kind).toBe('chef')
    expect(buildOffMetaFlair(sampleDetection, { won: false, kills: 8, deaths: 5 })?.kind).toBe('chef')
    expect(buildOffMetaFlair(sampleDetection, { won: false, kills: 3, deaths: 6 })?.kind).toBe('experimental')
  })
})
