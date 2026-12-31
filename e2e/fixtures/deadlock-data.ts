export const MATCH_ID_NORMAL = 157818363
export const MATCH_ID_BRAWL = 157818404
export const PLAYER_ID_PRIMARY = 1001
export const PLAYER_ID_SECONDARY = 1002
export const PLAYER_ID_SVP = 1007
export const PLAYER_ID_LOW_IMPACT = 1012
export const PLAYER_ID_UNRANKED = 9001

/** Fixed anchor timestamp: 2026-12-25T12:00:00Z */
export const FIXED_NOW_MS = Date.parse('2026-12-25T12:00:00Z')
export const MATCH_START_TIME_S = Math.floor(Date.parse('2026-12-24T19:30:00Z') / 1000)

interface MockHeroSeed {
  id: number
  className: string
  name: string
  heroType: string
  ui: [number, number, number]
}

const HERO_SEEDS: MockHeroSeed[] = [
  {
    id: 1,
    className: 'hero_atlas',
    name: 'Abrams',
    heroType: 'brawler',
    ui: [204, 128, 42],
  },
  {
    id: 2,
    className: 'hero_bebop',
    name: 'Bebop',
    heroType: 'brawler',
    ui: [196, 86, 62],
  },
  {
    id: 3,
    className: 'hero_chrono',
    name: 'Paradox',
    heroType: 'assassin',
    ui: [134, 96, 206],
  },
  {
    id: 4,
    className: 'hero_dynamo',
    name: 'Dynamo',
    heroType: 'support',
    ui: [92, 168, 198],
  },
  {
    id: 5,
    className: 'hero_forge',
    name: 'McGinnis',
    heroType: 'support',
    ui: [120, 174, 72],
  },
  {
    id: 6,
    className: 'hero_ghost',
    name: 'Lady Geist',
    heroType: 'mystic',
    ui: [174, 88, 148],
  },
  {
    id: 7,
    className: 'hero_haze',
    name: 'Haze',
    heroType: 'marksman',
    ui: [218, 164, 58],
  },
  {
    id: 8,
    className: 'hero_gigawatt',
    name: 'Seven',
    heroType: 'mystic',
    ui: [112, 142, 224],
  },
  {
    id: 9,
    className: 'hero_wraith',
    name: 'Wraith',
    heroType: 'marksman',
    ui: [164, 102, 214],
  },
  {
    id: 10,
    className: 'hero_yamato',
    name: 'Yamato',
    heroType: 'assassin',
    ui: [198, 92, 92],
  },
  {
    id: 11,
    className: 'hero_astro',
    name: 'Holliday',
    heroType: 'marksman',
    ui: [212, 146, 64],
  },
  {
    id: 12,
    className: 'hero_doorman',
    name: 'Doorman',
    heroType: 'support',
    ui: [108, 152, 198],
  },
]

export const MOCK_HEROES = HERO_SEEDS.map(h => ({
  id: h.id,
  class_name: h.className,
  name: h.name,
  hero_type: h.heroType,
  colors: { ui: h.ui },
  images: {
    icon_hero_card_webp: '',
    icon_hero_card: '',
    icon_image_small_webp: '',
    icon_image_small: '',
    top_bar_vertical_image_webp: '',
    top_bar_vertical_image: '',
    background_image_webp: '',
    background_image: '',
    name_image: null,
  },
  tags: [h.heroType],
  popular_items: {
    early_game: [
      { item_id: 201, pick_pct: 62, winrate_pct: 53.5 },
      { item_id: 205, pick_pct: 58, winrate_pct: 52.8 },
      { item_id: 209, pick_pct: 48, winrate_pct: 51.9 },
    ],
    mid_game: [
      { item_id: 202, pick_pct: 54, winrate_pct: 54.8 },
      { item_id: 206, pick_pct: 51, winrate_pct: 55.1 },
      { item_id: 210, pick_pct: 44, winrate_pct: 54.0 },
    ],
    late_game: [
      { item_id: 204, pick_pct: 42, winrate_pct: 56.4 },
      { item_id: 208, pick_pct: 38, winrate_pct: 55.9 },
      { item_id: 212, pick_pct: 35, winrate_pct: 56.2 },
    ],
  },
}))

interface MockItemSeed {
  id: number
  className: string
  name: string
  slot: 'weapon' | 'vitality' | 'spirit'
  tier: number
  cost: number
  isActive?: boolean
  shopFilters?: string[]
  components?: string[]
  properties?: Record<string, { value: string }>
  summary: string
}

const ITEM_SEEDS: MockItemSeed[] = [
  {
    id: 201,
    className: 'upgrade_close_range',
    name: 'Close Quarters',
    slot: 'weapon',
    tier: 1,
    cost: 800,
    shopFilters: ['weapon_damage'],
    properties: {
      BonusWeaponPower: { value: '20' },
      BonusBulletShieldMaxHealth: { value: '85' },
    },
    summary: 'Повышает урон оружия в ближнем бою.',
  },
  {
    id: 202,
    className: 'upgrade_active_reload',
    name: 'Active Reload',
    slot: 'weapon',
    tier: 2,
    cost: 1600,
    shopFilters: ['fire_rate', 'lifesteal'],
    properties: {
      BonusFireRate: { value: '20' },
      BulletLifestealPercent: { value: '14' },
    },
    summary: 'Ускоряет перезарядку и дает вампиризм пулями.',
  },
  {
    id: 203,
    className: 'upgrade_headhunter',
    name: 'Headhunter',
    slot: 'weapon',
    tier: 3,
    cost: 3200,
    shopFilters: ['weapon_damage'],
    components: ['upgrade_headshot_booster'],
    properties: {
      BonusWeaponPower: { value: '28' },
      BonusHealth: { value: '100' },
    },
    summary: 'Усиливает критические попадания в голову.',
  },
  {
    id: 204,
    className: 'upgrade_glass_cannon',
    name: 'Glass Cannon',
    slot: 'weapon',
    tier: 4,
    cost: 6400,
    shopFilters: ['weapon_damage'],
    properties: {
      BonusWeaponPower: { value: '70' },
      BonusFireRate: { value: '15' },
    },
    summary: 'Огромный прирост урона оружия за убийства.',
  },
  {
    id: 213,
    className: 'upgrade_headshot_booster',
    name: 'Headshot Booster',
    slot: 'weapon',
    tier: 1,
    cost: 800,
    shopFilters: ['weapon_damage'],
    properties: {
      BonusWeaponPower: { value: '12' },
    },
    summary: 'Дополнительный урон при выстреле в голову.',
  },
  {
    id: 214,
    className: 'upgrade_aprounds',
    name: 'Armor Piercing Rounds',
    slot: 'weapon',
    tier: 4,
    cost: 6400,
    shopFilters: ['weapon_damage'],
    properties: {
      BonusWeaponPower: { value: '36' },
    },
    summary: 'Игнорирует часть брони цели.',
  },

  {
    id: 205,
    className: 'upgrade_health',
    name: 'Extra Health',
    slot: 'vitality',
    tier: 1,
    cost: 800,
    shopFilters: ['durability'],
    properties: {
      BonusHealth: { value: '175' },
      BonusWeaponPower: { value: '6' },
    },
    summary: 'Увеличивает запас здоровья на линии.',
  },
  {
    id: 206,
    className: 'upgrade_bullet_armor',
    name: 'Bullet Armor',
    slot: 'vitality',
    tier: 2,
    cost: 1600,
    shopFilters: ['durability', 'bullet_armor'],
    properties: {
      BulletArmorDamageReduction: { value: '25' },
      BonusWeaponPower: { value: '6' },
    },
    summary: 'Снижает входящий урон от пуль.',
  },
  {
    id: 207,
    className: 'upgrade_healbane',
    name: 'Healbane',
    slot: 'vitality',
    tier: 2,
    cost: 1600,
    shopFilters: ['anti_heal'],
    properties: {
      BonusHealth: { value: '75' },
      HealAmpReceivePenaltyPercent: { value: '-40' },
    },
    summary: 'Снижает лечение врагов на 40%.',
  },
  {
    id: 208,
    className: 'upgrade_colossus',
    name: 'Colossus',
    slot: 'vitality',
    tier: 4,
    cost: 6400,
    isActive: true,
    shopFilters: ['durability'],
    properties: {
      BonusHealth: { value: '600' },
      BulletArmorDamageReduction: { value: '40' },
      TechArmorDamageReduction: { value: '40' },
    },
    summary: 'Активная броня и замедление врагов вокруг.',
  },
  {
    id: 215,
    className: 'upgrade_debuff_reducer',
    name: 'Debuff Reducer',
    slot: 'vitality',
    tier: 2,
    cost: 1600,
    shopFilters: ['durability'],
    properties: {
      StatusResistancePercent: { value: '28' },
      BonusHealth: { value: '75' },
    },
    summary: 'Сокращает длительность контроля и дебаффов.',
  },
  {
    id: 216,
    className: 'upgrade_improved_bullet_armor',
    name: 'Improved Bullet Armor',
    slot: 'vitality',
    tier: 3,
    cost: 3200,
    components: ['upgrade_bullet_armor'],
    shopFilters: ['durability', 'bullet_armor'],
    properties: {
      BulletArmorDamageReduction: { value: '45' },
      BonusWeaponPower: { value: '10' },
    },
    summary: 'Усиленная защита от оружейного урона.',
  },

  {
    id: 209,
    className: 'upgrade_extra_charge',
    name: 'Extra Charge',
    slot: 'spirit',
    tier: 1,
    cost: 800,
    shopFilters: ['spirit_power'],
    properties: {
      BonusAbilityCharges: { value: '1' },
      TechPower: { value: '8' },
    },
    summary: 'Добавляет дополнительный заряд способности.',
  },
  {
    id: 210,
    className: 'upgrade_cold_front',
    name: 'Cold Front',
    slot: 'spirit',
    tier: 2,
    cost: 1600,
    isActive: true,
    shopFilters: ['spirit_power', 'crowd_control'],
    properties: {
      TechPower: { value: '12' },
      TechArmorDamageReduction: { value: '10' },
    },
    summary: 'Активный импульс холода с замедлением.',
  },
  {
    id: 211,
    className: 'upgrade_aoe_silence',
    name: 'Silence Glyph',
    slot: 'spirit',
    tier: 3,
    cost: 3200,
    isActive: true,
    shopFilters: ['crowd_control'],
    properties: {
      TechPower: { value: '16' },
    },
    summary: 'Накладывает немоту на врагов в области.',
  },
  {
    id: 212,
    className: 'upgrade_boundless_spirit',
    name: 'Boundless Spirit',
    slot: 'spirit',
    tier: 4,
    cost: 6400,
    shopFilters: ['spirit_power'],
    properties: {
      TechPower: { value: '60' },
      BonusHealth: { value: '300' },
    },
    summary: 'Максимальный прирост спиритической силы.',
  },
  {
    id: 217,
    className: 'upgrade_duration_extender',
    name: 'Duration Extender',
    slot: 'spirit',
    tier: 2,
    cost: 1600,
    shopFilters: ['spirit_power'],
    properties: {
      BonusAbilityDurationPercent: { value: '16' },
      BonusHealth: { value: '100' },
    },
    summary: 'Продлевает действие способностей.',
  },
  {
    id: 218,
    className: 'upgrade_cooldown_reduction',
    name: 'Superior Cooldown',
    slot: 'spirit',
    tier: 3,
    cost: 3200,
    shopFilters: ['spirit_power'],
    properties: {
      CooldownReduction: { value: '24' },
    },
    summary: 'Сокращает перезарядку способностей.',
  },
  // Holiday / Event item to verify ADR-0008 isolation
  {
    id: 299,
    className: 'upgrade_christmas_miracle',
    name: 'Christmas Miracle',
    slot: 'vitality',
    tier: 1,
    cost: 0,
    properties: {},
    summary: 'Сезонный предмет брокера.',
  },
]

export const MOCK_ITEMS_UPGRADE = ITEM_SEEDS.map(it => ({
  id: it.id,
  class_name: it.className,
  name: it.name,
  item_slot_type: it.slot,
  item_tier: it.tier,
  cost: it.cost,
  is_active_item: Boolean(it.isActive),
  shopable: true,
  disabled: false,
  image_webp: '',
  image: '',
  shop_image_webp: '',
  shop_image: '',
  description: { desc: it.summary },
  component_items: it.components ?? [],
  shop_filters: it.shopFilters ?? [],
  properties: it.properties ?? {},
}))

export const MOCK_ABILITIES = HERO_SEEDS.flatMap(h =>
  [1, 2, 3, 4].map(slot => ({
    id: 5000 + h.id * 10 + slot,
    class_name: `${h.className}_ability_${slot}`,
    name: `${h.name} Skill ${slot}`,
    hero: h.id,
    ability_type: slot === 4
      ? 'ultimate'
      : 'signature',
    image_webp: '',
    image: '',
  })),
)

const RANK_NAMES = [
  'Obscurus',
  'Initiate',
  'Seeker',
  'Alchemist',
  'Arcanist',
  'Ritualist',
  'Emissary',
  'Archon',
  'Oracle',
  'Phantom',
  'Ascendant',
  'Eternus',
]

export const MOCK_RANKS = RANK_NAMES.map((name, tier) => ({
  tier,
  name,
  color: '#d4922a',
  images: {},
}))

export const MOCK_GENERIC_DATA = {
  lane_info: [
    { lane_name: 'Yellow', css_class: 'yellow' },
    { lane_name: 'Unused', css_class: '' },
    { lane_name: 'Unused', css_class: '' },
    { lane_name: 'Blue', css_class: 'blue' },
    { lane_name: 'Unused', css_class: '' },
    { lane_name: 'Green', css_class: 'green' },
  ],
}

export const MOCK_MISC_ENTITIES = [
  {
    class_name: 'golden_statue',
    name: 'Golden Statue',
    buff_type_name: 'Statue Buff',
    is_permanent_pickup: true,
    buff_type_value_unit: '%',
  },
]

export const MOCK_PATCH_DAYS = ['2026-12-10T18:00:00Z', '2026-11-15T18:00:00Z']

export const MOCK_MAP = {
  radius: 10752,
  images: {
    minimap: '',
    mid: '',
    plain: '',
  },
  objective_positions: {
    team0_core: { left_relative: 0.35, top_relative: 0.88 },
    team1_core: { left_relative: 0.35, top_relative: 0.08 },
    team0_titan: { left_relative: 0.45, top_relative: 0.84 },
    team1_titan: { left_relative: 0.45, top_relative: 0.12 },
    team0_tier1_1: { left_relative: 0.14, top_relative: 0.62 },
    team0_tier2_1: { left_relative: 0.16, top_relative: 0.74 },
    team1_tier1_1: { left_relative: 0.14, top_relative: 0.32 },
    team1_tier2_1: { left_relative: 0.16, top_relative: 0.2 },
    team0_tier1_4: { left_relative: 0.45, top_relative: 0.62 },
    team0_tier2_4: { left_relative: 0.45, top_relative: 0.73 },
    team1_tier1_4: { left_relative: 0.45, top_relative: 0.32 },
    team1_tier2_4: { left_relative: 0.45, top_relative: 0.21 },
    team0_tier1_6: { left_relative: 0.76, top_relative: 0.62 },
    team0_tier2_6: { left_relative: 0.74, top_relative: 0.74 },
    team1_tier1_6: { left_relative: 0.76, top_relative: 0.32 },
    team1_tier2_6: { left_relative: 0.74, top_relative: 0.2 },
  },
  zipline_paths: [
    {
      color: '#d9871e',
      origin: [0, 0, 0],
      P0_points: [
        [-6800, -7600, 0],
        [-7000, 0, 0],
        [-6800, 7600, 0],
      ],
    },
    {
      color: '#537fd6',
      origin: [0, 0, 0],
      P0_points: [
        [0, -7800, 0],
        [0, 0, 0],
        [0, 7800, 0],
      ],
    },
    {
      color: '#6fa829',
      origin: [0, 0, 0],
      P0_points: [
        [6800, -7600, 0],
        [7000, 0, 0],
        [6800, 7600, 0],
      ],
    },
  ],
}

export const MOCK_STEAM_PROFILES = [
  {
    account_id: 1001,
    personaname: 'AbramsMain',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'DE',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266729/',
    matches_played_last_30d: 42,
  },
  {
    account_id: 1002,
    personaname: 'BebopHook',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'PL',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266730/',
    matches_played_last_30d: 29,
  },
  {
    account_id: 1003,
    personaname: 'ParadoxTime',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'FI',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266731/',
    matches_played_last_30d: 21,
  },
  {
    account_id: 1004,
    personaname: 'DynamoOrb',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'SE',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266732/',
    matches_played_last_30d: 18,
  },
  {
    account_id: 1005,
    personaname: 'McGinnisWall',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'NL',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266733/',
    matches_played_last_30d: 15,
  },
  {
    account_id: 1006,
    personaname: 'GeistSoul',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'FR',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266734/',
    matches_played_last_30d: 12,
  },
  {
    account_id: 1007,
    personaname: 'HazeCarry',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'GB',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266735/',
    matches_played_last_30d: 36,
  },
  {
    account_id: 1008,
    personaname: 'SevenVolt',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'UA',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266736/',
    matches_played_last_30d: 24,
  },
  {
    account_id: 1009,
    personaname: 'WraithCard',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'CZ',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266737/',
    matches_played_last_30d: 19,
  },
  {
    account_id: 1010,
    personaname: 'YamatoBlade',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'JP',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266738/',
    matches_played_last_30d: 14,
  },
  {
    account_id: 1011,
    personaname: 'HollidayShot',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'US',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266739/',
    matches_played_last_30d: 11,
  },
  {
    account_id: 1012,
    personaname: 'DoormanFeed',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'DE',
    profileurl: 'https://steamcommunity.com/profiles/76561197960266740/',
    matches_played_last_30d: 8,
  },
  {
    account_id: 39734273,
    personaname: 'DirectSteam64',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: 'DE',
    profileurl: 'https://steamcommunity.com/profiles/76561198000000001/',
    matches_played_last_30d: 17,
  },
  {
    account_id: 9001,
    personaname: 'NewPlayerUnranked',
    avatarmedium: '',
    avatar: '',
    avatarfull: '',
    countrycode: null,
    profileurl: null,
    matches_played_last_30d: 0,
  },
]

function buildStatSeries(params: {
  finalNw: number
  laneNwAt9m: number
  kills: number
  deaths: number
  assists: number
  damage: number
  bossDamage: number
  healing: number
  deathLoss: number
  durationS: number
}) {
  const times = [
    180,
    360,
    540,
    720,
    900,
    1080,
    1260,
    1440,
    1620,
    params.durationS,
  ]
  return times.map((t, idx) => {
    const frac = (idx + 1) / times.length
    const nw = t <= 540
      ? Math.round(params.laneNwAt9m * (t / 540))
      : Math.round(params.laneNwAt9m + (params.finalNw - params.laneNwAt9m) * ((t - 540) / Math.max(1, params.durationS - 540)))
    return {
      time_stamp_s: t,
      net_worth: nw,
      level: Math.max(1, Math.round(20 * frac)),
      kills: Math.round(params.kills * frac),
      deaths: Math.round(params.deaths * frac),
      assists: Math.round(params.assists * frac),
      creep_kills: Math.round(115 * frac),
      neutral_kills: Math.round(22 * frac),
      possible_creeps: Math.round(150 * frac),
      denies: Math.round(8 * frac),
      player_damage: Math.round(params.damage * frac),
      player_damage_taken: Math.round(params.damage * 0.85 * frac),
      creep_damage: Math.round(14000 * frac),
      neutral_damage: Math.round(6000 * frac),
      boss_damage: Math.round(params.bossDamage * frac),
      player_healing: Math.round(params.healing * frac),
      self_healing: Math.round(params.healing * 0.65 * frac),
      teammate_healing: Math.round(params.healing * 0.35 * frac),
      heal_prevented: Math.round(1400 * frac),
      heal_lost: 0,
      damage_mitigated: Math.round(5200 * frac),
      damage_absorbed: Math.round(900 * frac),
      player_barriering: Math.round(800 * frac),
      max_health: Math.round(1200 + 1800 * frac),
      shots_hit: Math.round(320 * frac),
      shots_missed: Math.round(260 * frac),
      hero_bullets_hit: Math.round(180 * frac),
      hero_bullets_hit_crit: Math.round(34 * frac),
      gold_sources: [
        {
          source: 1,
          gold: Math.round(nw * 0.34),
          kills: Math.round(100 * frac),
        },
        {
          source: 2,
          gold: Math.round(nw * 0.16),
          kills: Math.round(8 * frac),
        },
        {
          source: 3,
          gold: Math.round(nw * 0.14),
          kills: Math.round(22 * frac),
        },
        {
          source: 4,
          gold: Math.round(nw * 0.12),
          kills: 2,
        },
        {
          source: 5,
          gold: Math.round(nw * 0.08),
          kills: 4,
        },
        {
          source: 6,
          gold: Math.round(nw * 0.06),
          kills: 12,
        },
        {
          source: 8,
          gold: Math.round(params.deathLoss * frac),
          kills: 0,
        },
        {
          source: 9,
          gold: Math.round(nw * 0.04),
          kills: Math.round(6 * frac),
        },
        {
          source: 12,
          gold: Math.round(nw * 0.06),
          kills: 2,
        },
      ],
    }
  })
}

function buildPlayerItems(heroId: number, includeEventItem: boolean) {
  const baseAb = 5000 + heroId * 10
  const items: Array<Record<string, number>> = [
    {
      item_id: baseAb + 1,
      game_time_s: 12,
      upgrade_id: 0,
      upgrade_info: 1 << 16,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: baseAb + 2,
      game_time_s: 75,
      upgrade_id: 0,
      upgrade_info: 1 << 16,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: baseAb + 3,
      game_time_s: 140,
      upgrade_id: 0,
      upgrade_info: 1 << 16,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: baseAb + 4,
      game_time_s: 320,
      upgrade_id: 0,
      upgrade_info: 1 << 16,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: baseAb + 1,
      game_time_s: 420,
      upgrade_id: 1,
      upgrade_info: 3 << 16,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 201,
      game_time_s: 150,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 205,
      game_time_s: 240,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 209,
      game_time_s: 380,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 202,
      game_time_s: 560,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 206,
      game_time_s: 740,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 210,
      game_time_s: 920,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 207,
      game_time_s: 1100,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 215,
      game_time_s: 1280,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 204,
      game_time_s: 1500,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
    {
      item_id: 208,
      game_time_s: 1680,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    },
  ]
  if (includeEventItem) {
    items.push({
      item_id: 299,
      game_time_s: 600,
      upgrade_id: 1,
      upgrade_info: 65536,
      flags: 0,
      sold_time_s: 0,
    })
  }
  return items
}

function buildMatchPaths(durationS: number) {
  const intervalS = 30
  const steps = Math.floor(durationS / intervalS) + 1
  const paths = []
  for (let slot = 1; slot <= 12; slot += 1) {
    const isTeam0 = slot <= 6
    const xPath: number[] = []
    const yPath: number[] = []
    const baseLaneX = ((slot - 1) % 3 - 1) * 4500
    for (let i = 0; i < steps; i += 1) {
      const progress = i / Math.max(1, steps - 1)
      const y = isTeam0
        ? Math.round(-6000 + progress * 10500)
        : Math.round(6000 - progress * 10500)
      const x = Math.round(baseLaneX + Math.sin(i * 0.7 + slot) * 900)
      xPath.push(x)
      yPath.push(y)
    }
    paths.push({
      player_slot: slot,
      x_min: -8000,
      x_max: 8000,
      y_min: -8000,
      y_max: 8000,
      x_path: xPath.map(v => Math.round(((v + 8000) / 16000) * 65535)),
      y_path: yPath.map(v => Math.round(((v + 8000) / 16000) * 65535)),
      health: Array.from({ length: steps }).fill(100),
      combat_type: Array.from({ length: steps }).fill(0),
      move_type: Array.from({ length: steps }).fill(0),
    })
  }
  return {
    version: 1,
    interval_s: intervalS,
    x_resolution: 65535,
    y_resolution: 65535,
    paths,
  }
}

function resolvePlayerProfileStats(accountId: number, team: 0 | 1, idx: number) {
  if (accountId === PLAYER_ID_PRIMARY) {
    return {
      finalNw: 42800,
      laneNwAt9m: 9800,
      kills: 13,
      deaths: 2,
      assists: 14,
      damage: 48500,
      bossDamage: 13500,
      healing: 11200,
      deathLoss: 450,
      lastHits: 128,
      denies: 9,
      level: 20,
    }
  }
  if (accountId === PLAYER_ID_SVP) {
    return {
      finalNw: 39200,
      laneNwAt9m: 9400,
      kills: 11,
      deaths: 3,
      assists: 9,
      damage: 44200,
      bossDamage: 8200,
      healing: 6200,
      deathLoss: 450,
      lastHits: 128,
      denies: 9,
      level: 20,
    }
  }
  if (accountId === PLAYER_ID_LOW_IMPACT) {
    return {
      finalNw: 16200,
      laneNwAt9m: 4900,
      kills: 0,
      deaths: 14,
      assists: 2,
      damage: 6400,
      bossDamage: 600,
      healing: 900,
      deathLoss: 5200,
      lastHits: 42,
      denies: 1,
      level: 13,
    }
  }
  if (team === 0) {
    return {
      finalNw: 33800 - idx * 700,
      laneNwAt9m: 7400,
      kills: 7,
      deaths: 4,
      assists: 10,
      damage: 27500,
      bossDamage: 7600,
      healing: 6200,
      deathLoss: 450,
      lastHits: 128,
      denies: 9,
      level: 20,
    }
  }
  return {
    finalNw: 29500 - (idx - 6) * 600,
    laneNwAt9m: 8400,
    kills: 5,
    deaths: 6,
    assists: 7,
    damage: 23500,
    bossDamage: 4100,
    healing: 6200,
    deathLoss: 450,
    lastHits: 128,
    denies: 9,
    level: 20,
  }
}

function buildMockDeathDetails(slot: number, team: 0 | 1, deaths: number, durationS: number, isLowImpact: boolean) {
  const killerSlot = team === 0
    ? 7
    : 1
  const ttk = isLowImpact
    ? 3
    : 6
  return Array.from({ length: deaths }, (_, dIdx) => {
    const t = Math.min(durationS - 30, Math.round(180 + ((durationS - 260) / Math.max(1, deaths)) * dIdx))
    const baseY = team === 0
      ? -1200 + dIdx * 240
      : 1200 - dIdx * 240
    const killerY = team === 0
      ? -1000 + dIdx * 240
      : 1000 - dIdx * 240
    return {
      game_time_s: t,
      time_to_kill_s: ttk,
      killer_player_slot: killerSlot,
      death_duration_s: t > 1200
        ? 48
        : 22,
      death_pos: {
        x: ((slot % 3) - 1) * 3200,
        y: baseY,
        z: 0,
      },
      killer_pos: {
        x: ((slot % 3) - 1) * 3000,
        y: killerY,
        z: 0,
      },
    }
  })
}

function buildMockNormalObjectives(durationS: number) {
  return [
    {
      team: 1,
      team_objective_id: 1,
      destroyed_time_s: 420,
      first_damage_time_s: 360,
      player_damage: 4200,
      creep_damage: 1800,
    },
    {
      team: 0,
      team_objective_id: 4,
      destroyed_time_s: 510,
      first_damage_time_s: 440,
      player_damage: 3900,
      creep_damage: 1600,
    },
    {
      team: 1,
      team_objective_id: 5,
      destroyed_time_s: 900,
      first_damage_time_s: 840,
      player_damage: 6500,
      creep_damage: 1400,
    },
    {
      team: 1,
      team_objective_id: 7,
      destroyed_time_s: 1260,
      first_damage_time_s: 1180,
      player_damage: 7100,
      creep_damage: 1200,
    },
    {
      team: 0,
      team_objective_id: 5,
      destroyed_time_s: 1140,
      first_damage_time_s: 1080,
      player_damage: 5800,
      creep_damage: 1100,
    },
    {
      team: 1,
      team_objective_id: 0,
      destroyed_time_s: durationS,
      first_damage_time_s: durationS - 60,
      player_damage: 9000,
      creep_damage: 800,
    },
  ]
}

export function buildMockMatchMetadata(matchId: number, mode: 'normal' | 'brawl' = 'normal') {
  const isBrawl = mode === 'brawl'
  const durationS = isBrawl
    ? 900
    : 1800
  const lanes = [1, 1, 4, 4, 6, 6]

  const players = HERO_SEEDS.map((hero, idx) => {
    const slot = idx + 1
    const team: 0 | 1 = idx < 6
      ? 0
      : 1
    const accountId = 1001 + idx
    const isLowImpact = accountId === PLAYER_ID_LOW_IMPACT
    const prof = resolvePlayerProfileStats(accountId, team, idx)

    return {
      account_id: accountId,
      player_slot: slot,
      team,
      hero_id: hero.id,
      kills: prof.kills,
      deaths: prof.deaths,
      assists: prof.assists,
      net_worth: prof.finalNw,
      last_hits: prof.lastHits,
      denies: prof.denies,
      assigned_lane: lanes[idx % 6]!,
      level: prof.level,
      player_rank_data: {
        initial_display_rank: isBrawl
          ? 0
          : 71 + (idx % 5),
      },
      items: buildPlayerItems(hero.id, accountId === PLAYER_ID_PRIMARY),
      stats: buildStatSeries({
        finalNw: prof.finalNw,
        laneNwAt9m: prof.laneNwAt9m,
        kills: prof.kills,
        deaths: prof.deaths,
        assists: prof.assists,
        damage: prof.damage,
        bossDamage: prof.bossDamage,
        healing: prof.healing,
        deathLoss: prof.deathLoss,
        durationS,
      }),
      death_details: buildMockDeathDetails(slot, team, prof.deaths, durationS, isLowImpact),
      power_up_buffs: isLowImpact
        ? []
        : [
            { type: 'golden_statue', value: 6, is_permanent: true },
          ],
    }
  })

  const damageMatrix = {
    sample_time_s: [180, 540, 1200, durationS],
    source_details: {
      stat_type: [0, 3, 5, 6],
      source_name: [
        'Bullet',
        'Spirit',
        'upgrade_healbane',
        'Stun',
      ],
    },
    damage_dealers: players.map(p => ({
      dealer_player_slot: p.player_slot,
      damage_sources: [
        {
          source_details_index: 0,
          damage_to_players: players
            .filter(t => t.team !== p.team)
            .slice(0, 3)
            .map(target => ({
              target_player_slot: target.player_slot,
              damage: [1200, 3600, 7800, 12400],
            })),
        },
        {
          source_details_index: 1,
          damage_to_players: players
            .filter(t => t.team !== p.team)
            .slice(0, 3)
            .map(target => ({
              target_player_slot: target.player_slot,
              damage: [600, 1800, 4200, 7600],
            })),
        },
        {
          source_details_index: 3,
          damage_to_players: players
            .filter(t => t.team !== p.team)
            .slice(0, 2)
            .map(target => ({
              target_player_slot: target.player_slot,
              damage: [
                2,
                6,
                12,
                p.account_id === PLAYER_ID_LOW_IMPACT
                  ? 2
                  : 24,
              ],
            })),
        },
      ],
    })),
  }

  return {
    match_info: {
      match_id: matchId,
      duration_s: durationS,
      start_time: MATCH_START_TIME_S,
      winning_team: 0,
      game_mode: isBrawl
        ? 4
        : 1,
      match_mode: isBrawl
        ? 1
        : 4,
      average_badge: isBrawl
        ? 0
        : 73,
      average_badge_team0: isBrawl
        ? 0
        : 74,
      average_badge_team1: isBrawl
        ? 0
        : 72,
      objectives: isBrawl
        ? []
        : buildMockNormalObjectives(durationS),
      mid_boss: isBrawl
        ? []
        : [
            {
              team_killed: 1,
              team_claimed: 0,
              destroyed_time_s: 1210,
              rejuvs_by_team: [3, 0],
            },
          ],
      match_paths: buildMatchPaths(durationS),
      players,
      damage_matrix: damageMatrix,
    },
  }
}

export function buildMockPlayerMatchHistory(accountId: number, totalCount = 35) {
  if (accountId === PLAYER_ID_UNRANKED)
    return []

  const heroRotation = [1, 7, 3, 2, 4]
  const modeRotation: Array<{ game_mode: number, match_mode: number }> = [
    { game_mode: 1, match_mode: 4 }, // Ranked
    { game_mode: 1, match_mode: 1 }, // Normal
    { game_mode: 4, match_mode: 1 }, // Street Brawl
  ]

  return Array.from({ length: totalCount }, (_, idx) => {
    const heroId = heroRotation[idx % heroRotation.length]!
    const mode = modeRotation[idx % modeRotation.length]!
    const playerTeam = idx % 2
    const won = idx % 3 !== 2
    const matchResult = won
      ? playerTeam
      : 1 - playerTeam
    return {
      account_id: accountId,
      match_id: MATCH_ID_NORMAL - idx * 10,
      hero_id: heroId,
      hero_level: 18,
      start_time: MATCH_START_TIME_S - idx * 3600 * 6,
      game_mode: mode.game_mode,
      match_mode: mode.match_mode,
      player_team: playerTeam,
      match_result: matchResult,
      player_kills: won
        ? 9 - (idx % 4)
        : 3 + (idx % 3),
      player_deaths: won
        ? 3 + (idx % 3)
        : 7 + (idx % 3),
      player_assists: 8 + (idx % 5),
      net_worth: mode.game_mode === 4
        ? 19500
        : 34500 - (idx % 5) * 1400,
      last_hits: 118 - (idx % 20),
      denies: 6,
      match_duration_s: mode.game_mode === 4
        ? 840
        : 1740 + (idx % 4) * 120,
      abandoned_time_s: idx === 5
        ? 620
        : null,
      team_abandoned: false,
      objectives_mask_team0: 0,
      objectives_mask_team1: 0,
    }
  })
}

export function buildMockPlayerHeroStats(accountId: number) {
  if (accountId === PLAYER_ID_UNRANKED)
    return []
  return [1, 7, 3, 2, 4].map((heroId, idx) => ({
    account_id: accountId,
    hero_id: heroId,
    matches_played: 18 - idx * 2,
    wins: 11 - idx,
    kills: (18 - idx * 2) * 8,
    deaths: (18 - idx * 2) * 4,
    assists: (18 - idx * 2) * 9,
    ending_level: 19,
    networth_per_min: 1160 - idx * 35,
    deaths_per_min: 0.14 + idx * 0.015,
    obj_damage_per_min: 280 - idx * 20,
    damage_per_min: 1120 - idx * 45,
    damage_per_soul: 0.96 - idx * 0.04,
    accuracy: 0.48 - idx * 0.02,
    crit_shot_rate: 0.19 - idx * 0.01,
    permanent_buff_matches: 12,
    permanent_buffs_per_min: 0.22,
    mvp_rated_matches: 14,
    mvp_rank_counts: [4, 3, 2],
    last_played: MATCH_START_TIME_S - idx * 7200,
    time_played: (18 - idx * 2) * 1800,
    matches: [],
    creeps_per_min: 4.5,
    denies_per_min: 0.35,
    damage_taken_per_min: 940,
    damage_taken_per_soul: 0.82,
    damage_mitigated_per_min: 220,
    denies_per_match: 7,
    kills_per_min: 0.28,
  }))
}

export function buildMockMateStats(accountId: number) {
  if (accountId === PLAYER_ID_UNRANKED)
    return []
  return [
    {
      mate_id: 1002,
      matches_played: 14,
      wins: 10,
      matches: [],
    },
    {
      mate_id: 1003,
      matches_played: 9,
      wins: 6,
      matches: [],
    },
    {
      mate_id: 1004,
      matches_played: 6,
      wins: 3,
      matches: [],
    },
  ].filter(m => m.mate_id !== accountId)
}

export const MOCK_ITEM_STATS = ITEM_SEEDS
  .filter(it => it.cost > 0)
  .map((it, idx) => ({
    item_id: it.id,
    bucket: 0,
    wins: 560 - idx * 14,
    losses: 440 + idx * 10,
    matches: 1000 - idx * 4,
    players: 980,
    sold: 40,
    avg_buy_time_s: it.tier * 340,
    avg_sell_time_s: 0,
  }))

export const MOCK_ITEM_ENEMY_BUCKETS = HERO_SEEDS.slice(6, 12).flatMap(enemy =>
  [206, 207, 211, 215, 208].map(itemId => ({
    item_id: itemId,
    bucket: enemy.id,
    wins: 145,
    losses: 105,
    matches: 250,
    players: 240,
    sold: 8,
    avg_buy_time_s: 820,
    avg_sell_time_s: 0,
  })),
)

export const MOCK_ITEM_FLOW = {
  summary: { matches: 1200, avg_net_worth: 35000 },
  reached_per_column: [1200, 1180, 1120, 1040, 960, 880],
  reached_wins_per_column: [630, 620, 590, 550, 510, 470],
  nodes: [
    {
      column: 0,
      item_id: 201,
      wins: 380,
      losses: 300,
      matches: 680,
      adjusted_win_rate: 0.55,
      avg_net_worth_at_buy: 1200,
    },
    {
      column: 1,
      item_id: 205,
      wins: 340,
      losses: 280,
      matches: 620,
      adjusted_win_rate: 0.54,
      avg_net_worth_at_buy: 2600,
    },
    {
      column: 2,
      item_id: 202,
      wins: 310,
      losses: 240,
      matches: 550,
      adjusted_win_rate: 0.56,
      avg_net_worth_at_buy: 5800,
    },
    {
      column: 3,
      item_id: 206,
      wins: 290,
      losses: 220,
      matches: 510,
      adjusted_win_rate: 0.56,
      avg_net_worth_at_buy: 9600,
    },
    {
      column: 4,
      item_id: 207,
      wins: 240,
      losses: 190,
      matches: 430,
      adjusted_win_rate: 0.55,
      avg_net_worth_at_buy: 14200,
    },
    {
      column: 5,
      item_id: 204,
      wins: 210,
      losses: 150,
      matches: 360,
      adjusted_win_rate: 0.58,
      avg_net_worth_at_buy: 23500,
    },
  ],
  edges: [
    {
      from_column: 0,
      from_item_id: 201,
      to_item_id: 205,
      wins: 200,
      losses: 150,
      matches: 350,
    },
    {
      from_column: 1,
      from_item_id: 205,
      to_item_id: 202,
      wins: 180,
      losses: 130,
      matches: 310,
    },
  ],
}

export const MOCK_ITEM_PAIRS = [
  {
    item_ids: [201, 202],
    wins: 320,
    losses: 240,
    matches: 560,
  },
  {
    item_ids: [206, 208],
    wins: 290,
    losses: 210,
    matches: 500,
  },
  {
    item_ids: [207, 210],
    wins: 260,
    losses: 200,
    matches: 460,
  },
]

export const MOCK_ITEM_WPA = [
  201,
  202,
  204,
  205,
  206,
  207,
  208,
  210,
  211,
  215,
].map((itemId, idx) => ({
  item_id: itemId,
  bucket: 0,
  wpa: 0.032 - idx * 0.002,
  wpa_low: 0.015 - idx * 0.002,
  wpa_high: 0.049 - idx * 0.002,
  standard_error: 0.008,
  grade: idx < 4
    ? 'A'
    : 'B',
  purchases: 420,
  effective_purchases: 390,
}))

export const MOCK_PERFORMANCE_CURVE = [
  180,
  360,
  540,
  720,
  900,
  1080,
  1260,
  1440,
  1620,
  1800,
].map((t, idx) => {
  const frac = (idx + 1) / 10
  return {
    game_time: t,
    net_worth_avg: Math.round(33000 * frac),
    net_worth_std: 2600,
    kills_avg: Number((6.5 * frac).toFixed(2)),
    assists_avg: Number((8.5 * frac).toFixed(2)),
    creep_kills_avg: Math.round(115 * frac),
    creep_kills_std: 18,
    neutral_kills_avg: Math.round(20 * frac),
    neutral_kills_std: 6,
    denies_avg: Number((7 * frac).toFixed(1)),
    denies_std: 3,
    player_damage_avg: Math.round(26000 * frac),
    player_damage_std: 4500,
    boss_damage_avg: Math.round(6200 * frac),
    boss_damage_std: 2100,
    boss_kills_avg: Number((2.2 * frac).toFixed(2)),
    deaths_avg: Number((5.2 * frac).toFixed(2)),
    deaths_std: 2.1,
    player_healing_avg: Math.round(6000 * frac),
    gold_lane_creep_avg: Math.round(11000 * frac),
    gold_lane_creep_orbs_avg: Math.round(3200 * frac),
    gold_neutral_creep_avg: Math.round(4500 * frac),
    gold_neutral_creep_orbs_avg: Math.round(1100 * frac),
    gold_player_avg: Math.round(4600 * frac),
    gold_player_orbs_avg: Math.round(1200 * frac),
    gold_breakable_avg: Math.round(1800 * frac),
    gold_treasure_avg: Math.round(2200 * frac),
    gold_boss_avg: Math.round(2400 * frac),
    gold_boss_orb_avg: Math.round(600 * frac),
    gold_death_loss_avg: Math.round(700 * frac),
    gold_denied_avg: Math.round(900 * frac),
    permanent_buffs_avg: Number((3.4 * frac).toFixed(2)),
    samples: 850,
  }
})

export const MOCK_HERO_COUNTER_STATS = HERO_SEEDS.slice(0, 6).flatMap(h =>
  HERO_SEEDS.slice(6, 12).map(enemy => ({
    hero_id: h.id,
    enemy_hero_id: enemy.id,
    wins: 520,
    matches_played: 1000,
  })),
)

export const MOCK_HERO_BENCHMARK_METRICS = HERO_SEEDS.map(h => ({
  bucket: h.id,
  net_worth_per_min: {
    avg: 1060,
    std: 180,
    percentile10: 820,
    percentile25: 940,
    percentile50: 1050,
    percentile75: 1180,
    percentile90: 1320,
  },
  player_damage_per_min: {
    avg: 920,
    std: 240,
    percentile10: 600,
    percentile25: 760,
    percentile50: 910,
    percentile75: 1090,
    percentile90: 1280,
  },
  boss_damage_per_min: {
    avg: 230,
    std: 110,
    percentile10: 80,
    percentile25: 150,
    percentile50: 220,
    percentile75: 310,
    percentile90: 420,
  },
  deaths_per_min: {
    avg: 0.19,
    std: 0.08,
    percentile10: 0.08,
    percentile25: 0.13,
    percentile50: 0.18,
    percentile75: 0.25,
    percentile90: 0.32,
  },
  accuracy: {
    avg: 0.44,
    std: 0.08,
    percentile10: 0.32,
    percentile25: 0.38,
    percentile50: 0.44,
    percentile75: 0.5,
    percentile90: 0.56,
  },
  crit_shot_rate: {
    avg: 0.17,
    std: 0.05,
    percentile10: 0.1,
    percentile25: 0.13,
    percentile50: 0.17,
    percentile75: 0.21,
    percentile90: 0.25,
  },
  permanent_buffs_per_min: {
    avg: 0.18,
    std: 0.08,
    percentile10: 0.08,
    percentile25: 0.12,
    percentile50: 0.17,
    percentile75: 0.24,
    percentile90: 0.31,
  },
}))

export const MOCK_SINGLE_METRICS = {
  accuracy: {
    avg: 0.44,
    std: 0.08,
    percentile10: 0.32,
    percentile25: 0.38,
    percentile50: 0.44,
    percentile75: 0.5,
    percentile90: 0.56,
  },
  crit_shot_rate: {
    avg: 0.17,
    std: 0.05,
    percentile10: 0.1,
    percentile25: 0.13,
    percentile50: 0.17,
    percentile75: 0.21,
    percentile90: 0.25,
  },
  permanent_buffs_per_min: {
    avg: 0.18,
    std: 0.08,
    percentile10: 0.08,
    percentile25: 0.12,
    percentile50: 0.17,
    percentile75: 0.24,
    percentile90: 0.31,
  },
}
