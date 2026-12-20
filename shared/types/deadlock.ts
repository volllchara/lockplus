export type ItemSlotType = 'weapon' | 'vitality' | 'spirit'

export type BuildStage = 'early' | 'mid' | 'late'

export type RecommendationStatus = 'keep' | 'replace' | 'missing'

export type SlotRole = 'core' | 'investment' | 'counter'

export type ThreatSeverity = 'low' | 'medium' | 'high'

export type TacticalTag =
  | 'anti_heal'
  | 'spirit_defense'
  | 'bullet_defense'
  | 'melee_defense'
  | 'anti_cc'
  | 'bullet_shred'
  | 'spirit_shred'
  | 'anti_mobility'
  | 'sustain_source'

export type CounterThreatKey =
  | 'spirit_defense'
  | 'bullet_defense'
  | 'melee_defense'
  | 'anti_heal'
  | 'anti_cc'
  | 'bullet_shred'
  | 'spirit_shred'
  | 'anti_mobility'

export interface DeadlockSemanticIcons {
  weapon: string
  vitality: string
  spirit: string
  bulletDamage: string
  spiritDamage: string
  meleeDamage: string
  bulletResist: string
  spiritResist: string
  heal: string
  antiHeal: string
  stun: string
  silence: string
  knockdown: string
  lifestealBullet: string
  lifestealSpirit: string
}

export const DEADLOCK_ICONS: DeadlockSemanticIcons = {
  weapon:
    'https://assets-bucket.deadlock-api.com/assets-api-res/images/shop/catalog/catalog_shop_tab_icon_weapon.webp',
  vitality:
    'https://assets-bucket.deadlock-api.com/assets-api-res/images/shop/catalog/catalog_shop_tab_icon_vitality.webp',
  spirit:
    'https://assets-bucket.deadlock-api.com/assets-api-res/images/shop/catalog/catalog_shop_tab_icon_spirit.webp',
  bulletDamage:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/gun.svg',
  spiritDamage:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/damage_magic_color.svg',
  meleeDamage:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/armor_melee.svg',
  bulletResist:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/resist_bullet_color.svg',
  spiritResist:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/resist_spirit_color.svg',
  heal: 'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/heal.svg',
  antiHeal:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/debuff_healing_reduction.svg',
  stun: 'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/condition_stun.svg',
  silence:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/condition_silence.svg',
  knockdown:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/condition_knockdown.svg',
  lifestealBullet:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/health_stealing_bullets_color.svg',
  lifestealSpirit:
    'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/health_stealing_spirit_color.svg',
}

export interface CostBonusStep {
  goldThreshold: number
  bonus: number
}

export interface HeroCostBonuses {
  weapon: CostBonusStep[]
  vitality: CostBonusStep[]
  spirit: CostBonusStep[]
}

export interface RankTierInfo {
  tier: number
  name: string
  color: string
  images: Record<string, string>
}

export interface ResolvedBadgeInfo {
  badge: number
  tier: number
  subrank: number
  label: string
  tierName: string
  color: string
  imageUrl: string | null
}

export interface CatalogHero {
  id: number
  className: string
  name: string
  heroType: string | null
  cardImage: string
  smallImage: string
  verticalImage: string
  backgroundImage: string
  nameSvg: string | null
  accentColor: string | null
  costBonuses: HeroCostBonuses
}

export interface CatalogItem {
  id: number
  className: string
  name: string
  slotType: ItemSlotType
  tier: number
  cost: number
  isActive: boolean
  shopable: boolean
  image: string
  shopImage: string
  summary: string
  componentClasses: string[]
}

export interface DeadlockCatalog {
  heroes: Record<number, CatalogHero>
  items: Record<number, CatalogItem>
  ranks: Record<number, RankTierInfo>
}

export interface MatchPlayerItem {
  itemId: number
  gameTimeS: number
  soldTimeS: number
}

export interface MatchPlayerTotals {
  playerDamage: number
  playerDamageTaken: number
  playerHealing: number
  selfHealing: number
  teammateHealing: number
  healPrevented: number
  damageMitigated: number
  weaponPower: number
  techPower: number
  bulletKills: number
  abilityKills: number
  meleeKills: number
}

export interface MatchPlayer {
  accountId: number
  personaName: string
  avatarUrl: string | null
  playerSlot: number
  team: 0 | 1
  heroId: number
  kills: number
  deaths: number
  assists: number
  netWorth: number
  lastHits: number
  denies: number
  assignedLane: number
  level: number
  rankBadge: number | null
  items: MatchPlayerItem[]
  totals: MatchPlayerTotals
}

export interface DamageMatrixSourceEntry {
  targetSlot: number
  finalValue: number
}

export interface DamageMatrixDealer {
  dealerSlot: number
  sources: Array<{
    statType: number
    sourceName: string
    targets: DamageMatrixSourceEntry[]
  }>
}

export interface NormalizedMatch {
  matchId: number
  durationS: number
  startTime: number
  winningTeam: 0 | 1
  gameMode: number
  matchMode: number
  averageBadge: number | null
  unlockedSlotsByTeam?: [number, number]
  isDemo: boolean
  players: MatchPlayer[]
  damageMatrix: DamageMatrixDealer[]
}

export interface ItemStatEntry {
  itemId: number
  wins: number
  losses: number
  matches: number
  sold: number
  avgBuyTimeS: number
  avgSellTimeS: number
}

export interface ItemFlowNode {
  column: number
  itemId: number
  wins: number
  losses: number
  matches: number
  adjustedWinRate: number
  avgNetWorthAtBuy: number
}

export interface ItemFlowData {
  totalMatches: number
  avgNetWorth: number
  reachedPerColumn: number[]
  reachedWinsPerColumn: number[]
  nodes: ItemFlowNode[]
}

export interface ItemPairStat {
  itemA: number
  itemB: number
  wins: number
  losses: number
  matches: number
}

export interface ThreatProfile {
  incomingDamage: {
    bullet: number
    spirit: number
    melee: number
    total: number
    bulletPct: number
    spiritPct: number
    meleePct: number
  }
  outgoingDamage: {
    bullet: number
    spirit: number
    melee: number
    dominantType: 'bullet' | 'spirit' | 'hybrid'
  }
  enemyHealingTotal: number
  enemyHealingPerMin: number
  enemySustainItemCount: number
  enemyCcSeconds: {
    hardCc: number
    slow: number
    total: number
    topTypes: Array<{ label: string; seconds: number }>
  }
  enemyDefenses: {
    bulletResistItems: number
    spiritResistItems: number
  }
  enemyMobilityThreats: number
  severities: {
    spiritThreat: ThreatSeverity
    bulletThreat: ThreatSeverity
    healThreat: ThreatSeverity
    ccThreat: ThreatSeverity
    mobilityThreat: ThreatSeverity
    armorShredNeed: ThreatSeverity
  }
  dataSource: 'damage_matrix' | 'player_stats_fallback'
}

export interface CategoryInvestmentStat {
  slotType: ItemSlotType
  souls: number
  slotCount: number
  bonusValue: number
  bonusUnit: '%' | ''
  currentThreshold: number
  nextThreshold: number | null
  soulsToNextThreshold: number | null
  hitSpike4800: boolean
  inDeadZoneBefore4800: boolean
}

export interface InvestmentComparisonSummary {
  actual: Record<ItemSlotType, CategoryInvestmentStat>
  recommended: Record<ItemSlotType, CategoryInvestmentStat>
  empiricalShare: Record<ItemSlotType, number>
}

export interface RecommendedItem {
  item: CatalogItem
  stage: BuildStage
  role: SlotRole
  score: number
  pickRatePct: number | null
  metaWinRate: number | null
  flowWinRateDelta: number | null
  matchupWinRate: number | null
  sampleSize: number
  avgBuyTimeS: number | null
  wasBought: boolean
  boughtAtS: number | null
  upgradesFrom: string[]
  tags: TacticalTag[]
  reasons: string[]
}

export interface ActualBuildItem {
  item: CatalogItem
  boughtAtS: number
  soldAtS: number | null
  stage: BuildStage
  status: RecommendationStatus
  metaWinRate: number | null
  pickRatePct: number | null
  note: string
}

export interface BuildInsight {
  id: string
  severity: ThreatSeverity
  category: 'defense' | 'counter' | 'offense' | 'investment' | 'summary'
  iconKey: keyof DeadlockSemanticIcons
  title: string
  detail: string
  suggestedItems: CatalogItem[]
}

export interface MatchBuildAnalysis {
  matchId: number
  isDemo: boolean
  durationS: number
  winningTeam: 0 | 1
  matchRank: ResolvedBadgeInfo | null
  statsFilterRank: ResolvedBadgeInfo
  player: {
    accountId: number
    personaName: string
    avatarUrl: string | null
    team: 0 | 1
    won: boolean
    kills: number
    deaths: number
    assists: number
    netWorth: number
    hero: CatalogHero
  }
  allies: Array<{ accountId: number; personaName: string; hero: CatalogHero; netWorth: number }>
  enemies: Array<{
    accountId: number
    personaName: string
    hero: CatalogHero
    netWorth: number
    kills: number
    deaths: number
    assists: number
    keyItems: CatalogItem[]
  }>
  threatProfile: ThreatProfile
  investments: InvestmentComparisonSummary
  buildAlignmentScore: number
  actualBuild: ActualBuildItem[]
  recommendedBuild: RecommendedItem[]
  missedHighImpactItems: RecommendedItem[]
  insights: BuildInsight[]
  statsMeta: {
    baselineSampleMatches: number
    matchupSampleMatches: number
    usedMatchupStats: boolean
    usedFlowStats: boolean
    usedSynergyStats: boolean
    minBadgeUsed: number
    optimizerRuntimeMs: number
  }
}
