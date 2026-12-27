import type {
  CatalogHero,
  CatalogItem,
  DeadlockCatalog,
  MatchPlayer,
  NormalizedMatch,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { buildMatchOverviewInteractions } from '../../shared/analyzer/match-interactions'
import { normalizeMatchPaths } from '../../shared/analyzer/match-normalizer'

function makeHero(id: number): CatalogHero {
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
  }
}

function makeItem(id: number, name: string): CatalogItem {
  return {
    id,
    className: `upgrade_${id}`,
    name,
    slotType: 'spirit',
    tier: 1,
    cost: 800,
    isActive: false,
    shopable: true,
    image: '/item.png',
    shopImage: '/item.png',
    summary: '',
    componentClasses: [],
  }
}

function makePlayer(slot: number, team: 0 | 1, overrides: Partial<MatchPlayer> = {}): MatchPlayer {
  return {
    accountId: 3000 + slot,
    personaName: `Player ${slot}`,
    avatarUrl: null,
    playerSlot: slot,
    team,
    heroId: slot,
    kills: 4,
    deaths: 3,
    assists: 5,
    netWorth: 24000,
    lastHits: 95,
    denies: 4,
    assignedLane: 1,
    level: 16,
    rankBadge: 71,
    items: [
      { itemId: 101, gameTimeS: 445, soldTimeS: 700 },
    ],
    abilityOrder: [
      { abilityId: 501, gameTimeS: 442, level: 2 },
    ],
    deathDetails: [],
    totals: {
      playerDamage: 18000,
      playerDamageTaken: 16000,
      playerHealing: 2000,
      selfHealing: 1500,
      teammateHealing: 500,
      healPrevented: 300,
      damageMitigated: 2500,
      bossDamage: 4000,
      weaponPower: 30,
      techPower: 25,
      bulletKills: 2,
      abilityKills: 2,
      meleeKills: 0,
    },
    ...overrides,
  }
}

describe('normalizeMatchPaths & buildMatchOverviewInteractions', () => {
  it('decodes match_paths coordinates, preserves last position while dead, and builds Statlocker-style events', () => {
    const rawPaths = {
      interval_s: 5,
      x_resolution: 256,
      y_resolution: 256,
      x_min: -10752,
      x_max: 10752,
      y_min: -10752,
      y_max: 10752,
      paths: [
        {
          player_slot: 1,
          x_pos: [128, 160, 0, 180],
          y_pos: [128, 160, 0, 180],
          health: [600, 500, 0, 600],
        },
      ],
    }

    const decoded = normalizeMatchPaths(rawPaths, new Map([
      [
        1,
        [10],
      ],
    ]), 15)
    expect(decoded).toBeDefined()
    expect(decoded!.stepS).toBe(5)
    expect(decoded!.players[0]!.samples).toHaveLength(4)
    // Sample 2 has health === 0 -> alive flag 0, carries forward previous valid position instead of jumping to (0, 0)
    expect(decoded!.players[0]!.samples[2]![2]).toBe(0)
    expect(decoded!.players[0]!.samples[2]![0]).toBe(decoded!.players[0]!.samples[1]![0])

    const match: NormalizedMatch = {
      matchId: 7001,
      durationS: 900,
      startTime: 1735000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      objectives: [
        {
          team: 1,
          objectiveId: 3,
          kind: 'guardian',
          lane: 3,
          destroyedTimeS: 520,
          firstDamageTimeS: 480,
          playerDamage: 3000,
          creepDamage: 1000,
        },
      ],
      midBoss: [
        { teamKilled: 0, teamClaimed: 0, destroyedTimeS: 800 },
      ],
      matchPaths: decoded,
      players: [
        makePlayer(1, 0),
        makePlayer(7, 1, {
          deathDetails: [
            {
              gameTimeS: 450,
              timeToKillS: 4.5,
              killerSlot: 1,
              deathDurationS: 25,
              deathPos: { x: 0, y: 0, z: 0 },
            },
          ],
        }),
      ],
      damageMatrix: [],
    }

    const catalog: DeadlockCatalog = {
      heroes: {
        1: makeHero(1),
        7: makeHero(7),
      },
      items: {
        101: makeItem(101, 'Extra Spirit'),
      },
      abilities: {
        501: {
          id: 501,
          className: 'ability_affliction',
          name: 'Affliction',
          heroId: 1,
          abilityType: 'signature',
          image: '/affliction.png',
        },
      },
      ranks: {},
      map: {
        radius: 10752,
        midImage: '/map.png',
        objectiveMarkers: [
          {
            key: 'team1_tier1_3',
            team: 1,
            kind: 'guardian',
            xNorm: 0.5,
            yNorm: 0.2,
          },
        ],
      },
    }

    const interactions = buildMatchOverviewInteractions({ match, catalog })
    expect(interactions.hasMovementPaths).toBe(true)
    expect(interactions.paths).toHaveLength(1)
    expect(interactions.mapObjectives[0]!.destroyedTimeS).toBe(520)
    expect(interactions.events.some(e => e.kind === 'purchase' && e.itemName === 'Extra Spirit')).toBe(true)
    expect(interactions.events.some(e => e.kind === 'sell' && e.itemName === 'Extra Spirit')).toBe(true)
    expect(interactions.events.some(e => e.kind === 'ability' && e.abilityName === 'Affliction')).toBe(true)
    expect(interactions.events.some(e => e.kind === 'kill')).toBe(true)
    expect(interactions.events.some(e => e.kind === 'objective')).toBe(true)
    expect(interactions.events.some(e => e.kind === 'mid_boss')).toBe(true)
    expect(interactions.playerStates).toHaveLength(2)
  })

  it('clamps extreme corner and spawn positions radially inside the circular minimap rim', () => {
    const cornerPaths = {
      interval_s: 5,
      x_resolution: 256,
      y_resolution: 256,
      x_min: -10752,
      x_max: 10752,
      y_min: -10752,
      y_max: 10752,
      paths: [
        {
          player_slot: 1,
          x_pos: [256, 0, 128],
          y_pos: [256, 0, 256],
          health: [600, 600, 600],
        },
      ],
    }

    const decoded = normalizeMatchPaths(cornerPaths, new Map(), 10)
    expect(decoded).toBeDefined()
    for (const [x, y] of decoded!.players[0]!.samples) {
      const dist = Math.hypot(x / 1000 - 0.5, y / 1000 - 0.5)
      expect(dist).toBeLessThanOrEqual(0.456)
    }
  })
})
