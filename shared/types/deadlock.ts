export type ItemSlotType = 'weapon' | 'vitality' | 'spirit'

export type BuildStage = 'early' | 'mid' | 'late'

export type RecommendationStatus = 'keep' | 'replace' | 'missing'

export type SlotRole = 'core' | 'investment' | 'counter'

export type ThreatSeverity = 'low' | 'medium' | 'high'

export type TacticalTag
  = | 'anti_heal'
    | 'spirit_defense'
    | 'bullet_defense'
    | 'melee_defense'
    | 'anti_cc'
    | 'bullet_shred'
    | 'spirit_shred'
    | 'anti_mobility'
    | 'sustain_source'

export type CounterThreatKey
  = | 'spirit_defense'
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

export interface HeroPopularItemEntry {
  itemId: number
  pickPct: number
  winratePct: number
}

export interface HeroKitProfile {
  baseMaxHealth: number
  baseBulletResist: number
  baseSpiritResist: number
  baseMoveSpeed: number
  baseStamina: number
  signatureAbilityIds: number[]
  hasHighSustainKit: boolean
  hasHighMobilityOrChannelKit: boolean
  hasHardCcKit: boolean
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
  tags?: string[]
  kit?: HeroKitProfile
  popularItems?: {
    early: HeroPopularItemEntry[]
    mid: HeroPopularItemEntry[]
    late: HeroPopularItemEntry[]
  }
}

export interface ItemCombatStats {
  bulletResist: number
  spiritResist: number
  meleeResist: number
  bonusHealth: number
  bonusBaseHealthPct: number
  combatBarrier: number
  statusResist: number
  slowResist: number
  antiHealPct: number
  bulletShredPct: number
  spiritShredPct: number
  fireRateSlowPct: number
  bulletLifestealPct: number
  spiritLifestealPct: number
  healthRegen: number
  oocRegen: number
  weaponDamagePct: number
  fireRatePct: number
  spiritPower: number
  cooldownReductionPct: number
  outgoingDamageReductionPct: number
  isAntiCcActive: boolean
  isAntiMobilityActive: boolean
  isBulletImmunity: boolean
  hasSelfHealEffect: boolean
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
  shopFilters?: string[]
  disabledShopFilters?: string[]
  corruptible?: boolean
  imbue?: string | null
  stats?: ItemCombatStats
}

export interface CatalogAbility {
  id: number
  className: string
  name: string
  heroId: number | null
  abilityType: string | null
  image: string
}

export interface CatalogBuffInfo {
  className: string
  name: string
  buffTypeName: string
  unit: string | null
}

export interface CatalogLaneInfo {
  index: number
  name: string
  cssClass: string | null
}

export interface CatalogMapInfo {
  radius: number
  midImage: string
  frameImage: string
}

export interface DeadlockCatalog {
  heroes: Record<number, CatalogHero>
  items: Record<number, CatalogItem>
  ranks: Record<number, RankTierInfo>
  abilities?: Record<number, CatalogAbility>
  abilitiesByClass?: Record<string, CatalogAbility>
  permanentBuffs?: Record<string, CatalogBuffInfo>
  lanes?: Record<number, CatalogLaneInfo>
  map?: CatalogMapInfo | null
  latestBigPatchTs?: number | null
}

export interface MatchPlayerItem {
  itemId: number
  gameTimeS: number
  soldTimeS: number
  flags?: number
  imbuedAbilityId?: number
  upgradeInfo?: number
  isUpgraded?: boolean
}

export interface MatchPlayerAbilityStep {
  abilityId: number
  gameTimeS: number
  level: number
}

export interface MatchPlayerStatSnapshot {
  timeStampS: number
  netWorth: number
  level: number
  kills: number
  deaths: number
  assists: number
  creepKills: number
  neutralKills: number
  possibleCreeps: number
  denies: number
  playerDamage: number
  playerDamageTaken: number
  creepDamage: number
  neutralDamage: number
  bossDamage: number
  playerHealing: number
  selfHealing: number
  teammateHealing: number
  healPrevented: number
  healLost: number
  damageMitigated: number
  damageAbsorbed: number
  playerBarriering: number
  maxHealth: number
  shotsHit: number
  shotsMissed: number
  heroBulletsHit: number
  heroBulletsHitCrit: number
  goldLaneCreep: number
  goldLaneCreepOrbs: number
  goldNeutralCreep: number
  goldPlayer: number
  goldAssists: number
  goldBoss: number
  goldTreasure: number
  goldBreakable: number
  goldDenied: number
  goldDeathLoss: number
  goldTeamBonus: number
}

export interface MatchPlayerDeathDetail {
  gameTimeS: number
  timeToKillS: number
  killerSlot: number
  deathDurationS: number
  deathPos: { x: number, y: number, z: number } | null
  killerPos: { x: number, y: number, z: number } | null
}

export interface MatchPlayerBuffSummary {
  type: string
  count: number
  isPermanent: boolean
  totalStatValue: number
  firstPickupTimeS: number | null
}

export interface MatchPlayerCustomStats {
  unspentGoldMinutes: number
  unspentApMinutes: number
  parrySuccess: number
  parryMiss: number
  heroHitRatePct: number | null
  headshotRatePct: number | null
}

export interface MatchPlayerTotals {
  playerDamage: number
  playerDamageTaken: number
  playerHealing: number
  selfHealing: number
  teammateHealing: number
  healPrevented: number
  healLost?: number
  damageMitigated: number
  damageAbsorbed?: number
  playerBarriering?: number
  maxHealth?: number
  creepDamage?: number
  neutralDamage?: number
  bossDamage?: number
  creepKills?: number
  neutralKills?: number
  shotsHit?: number
  shotsMissed?: number
  heroBulletsHit?: number
  heroBulletsHitCrit?: number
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
  abilityOrder?: MatchPlayerAbilityStep[]
  statSnapshots?: MatchPlayerStatSnapshot[]
  deathDetails?: MatchPlayerDeathDetail[]
  buffs?: MatchPlayerBuffSummary[]
  customStats?: MatchPlayerCustomStats
  totals: MatchPlayerTotals
}

export interface DamageMatrixSourceEntry {
  targetSlot: number
  finalValue: number
  laneValue?: number
  midValue?: number
  lateValue?: number
}

export interface DamageMatrixDealer {
  dealerSlot: number
  sources: Array<{
    statType: number
    sourceName: string
    targets: DamageMatrixSourceEntry[]
  }>
}

export type MatchObjectiveKind = 'core' | 'guardian' | 'walker' | 'titan' | 'shrine' | 'base_guardian'

export interface MatchObjectiveEvent {
  team: 0 | 1
  objectiveId: number
  kind: MatchObjectiveKind
  lane: number | null
  destroyedTimeS: number
  firstDamageTimeS: number
  playerDamage: number
  creepDamage: number
}

export interface MatchMidBossEvent {
  teamKilled: 0 | 1
  teamClaimed: 0 | 1
  destroyedTimeS: number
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
  walkerUnlockTimesByTeam?: [number[], number[]]
  objectives?: MatchObjectiveEvent[]
  midBoss?: MatchMidBossEvent[]
  sampleTimesS?: number[]
  bannedHeroIds?: number[]
  heroBuildIds?: Record<number, number>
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

export interface EnemyHeroItemStatEntry extends ItemStatEntry {
  enemyHeroId: number
}

interface ItemFlowNode {
  column: number
  itemId: number
  wins: number
  losses: number
  matches: number
  adjustedWinRate: number
  avgNetWorthAtBuy: number
}

export interface ItemFlowEdge {
  fromColumn: number
  fromItemId: number
  toItemId: number
  wins: number
  losses: number
  matches: number
}

export interface ItemFlowData {
  totalMatches: number
  avgNetWorth: number
  reachedPerColumn: number[]
  reachedWinsPerColumn: number[]
  nodes: ItemFlowNode[]
  edges?: ItemFlowEdge[]
}

export type WpaGradeLabel
  = | 'clearly_better'
    | 'better'
    | 'unclear'
    | 'worse'
    | 'clearly_worse'

export interface ItemWpaEntry {
  itemId: number
  wpa: number
  wpaLow: number
  wpaHigh: number
  grade: WpaGradeLabel
  purchases: number
  effectivePurchases: number
}

export interface ItemWpaStateEntry extends ItemWpaEntry {
  bucket: number
  standardError: number
}

export interface PerformanceCurvePoint {
  gameTimeS: number
  netWorthAvg: number
  netWorthStd: number
  creepKillsAvg: number
  neutralKillsAvg: number
  deniesAvg: number
  playerDamageAvg: number
  bossDamageAvg: number
  deathsAvg: number
  goldLaneCreepAvg: number
  goldNeutralCreepAvg: number
  goldBreakableAvg: number
  goldBossAvg: number
  permanentBuffsAvg: number | null
  samples: number
}

export interface AbilityMaxFirstEntry {
  abilityId: number | null
  wins: number
  losses: number
  matches: number
  players: number
}

export interface ItemPairStat {
  itemA: number
  itemB: number
  wins: number
  losses: number
  matches: number
}

export interface DamageSplitBreakdown {
  bullet: number
  spirit: number
  melee: number
  total: number
  bulletPct: number
  spiritPct: number
  meleePct: number
}

export interface ThreatDamageSource {
  sourceName: string
  label: string
  dealerSlot: number
  heroId: number | null
  heroName: string
  damageType: 'bullet' | 'spirit' | 'melee'
  damage: number
  lethalDamage: number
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
    preMitigation?: DamageSplitBreakdown
    mitigated?: { bullet: number, spirit: number, melee: number, total: number }
    lethal?: DamageSplitBreakdown
    byPhase?: {
      lane: DamageSplitBreakdown
      mid: DamageSplitBreakdown
      late: DamageSplitBreakdown
    }
    topSources?: ThreatDamageSource[]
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
  enemyHealingDetails?: {
    directHealing: number
    combatRegen: number
    healPrevented: number
    totalEffectiveSustain: number
    sustainToDamageRatioPct: number
    allyAntiHealItemCount: number
    allyAntiHealCoveragePct: number
  }
  enemyCcSeconds: {
    hardCc: number
    hardCcPerMin?: number
    slow: number
    total: number
    topTypes: Array<{ label: string, seconds: number }>
  }
  enemyDefenses: {
    bulletResistItems: number
    spiritResistItems: number
    avgBulletResistPct?: number
    avgSpiritResistPct?: number
    weightedBulletResistPct?: number
    weightedSpiritResistPct?: number
  }
  playerCombatEhp?: {
    maxHealth: number
    bulletResistPct: number
    spiritResistPct: number
    meleeResistPct: number
    barrier: number
    bulletEhp: number
    spiritEhp: number
    weightedEhp: number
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
  context: MatchContextSignals
  dataSource: 'damage_matrix' | 'player_stats_fallback'
}

export interface MatchContextSignals {
  economyState: 'ahead' | 'even' | 'behind'
  netWorthDiffPct: number
  focusPressure: number
  playerArchetype: 'weapon' | 'spirit' | 'vitality' | 'hybrid'
  allyDamageSplit: {
    bulletPct: number
    spiritPct: number
    meleePct: number
    skewedType: 'bullet' | 'spirit' | 'balanced'
  }
  laneOpponents: Array<{
    accountId: number
    heroId: number
    heroName: string
  }>
  laneThreat: {
    bulletPct: number
    spiritPct: number
    meleePct: number
    hasHighSustain: boolean
    hasHighCc: boolean
  }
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
  spike4800Bonus: number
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
  wpaLow: number | null
  wpaGrade: WpaGradeLabel | null
  matchupWinRate: number | null
  sampleSize: number
  avgBuyTimeS: number | null
  wasBought: boolean
  boughtAtS: number | null
  upgradesFrom: string[]
  tags: TacticalTag[]
  reasons: string[]
}

export type PurchaseStepStage = 'lane' | 'early_mid' | 'mid' | 'late'
export type PurchaseStepAction = 'buy' | 'upgrade' | 'temporary'

export interface PurchaseStep {
  step: number
  item: CatalogItem
  stage: PurchaseStepStage
  action: PurchaseStepAction
  role: SlotRole
  incrementalCost: number
  cumulativeSouls: number
  upgradesFrom: CatalogItem | null
  upgradesInto: string | null
  replacesTempItem: string | null
  wasBought: boolean
  boughtAtS: number | null
  reason: string
}

export interface ActualBuildItem {
  item: CatalogItem
  boughtAtS: number
  soldAtS: number | null
  stage: BuildStage
  status: RecommendationStatus
  metaWinRate: number | null
  pickRatePct: number | null
  marginalImpact: number | null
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

export type CoachingDimensionKey = 'laning' | 'economy' | 'abilities' | 'positioning' | 'build'

export interface CoachingActionItem {
  id: string
  dimension: CoachingDimensionKey
  priority: ThreatSeverity
  title: string
  evidence: string
  recommendation: string
  impactLabel: string
  iconKey?: keyof DeadlockSemanticIcons
  suggestedItems?: CatalogItem[]
}

export interface LaningCoachingSection {
  laneName: string
  laneOpponents: string[]
  netWorthAt9m: number | null
  laneDiffAt9m: number | null
  benchNetWorthAt9m: number | null
  creepKillsAt9m: number | null
  possibleCreepsAt9m: number | null
  csEfficiencyPct: number | null
  deniesAt9m: number | null
  earlyDeaths: number
  verdict: 'won' | 'even' | 'lost'
  summary: string
}

export interface EconomyCurvePoint {
  minute: number
  playerNw: number
  benchNw: number | null
  diff: number | null
}

export interface EconomyCoachingSection {
  soulsPerMin: number
  benchSoulsPerMin: number | null
  netWorthZScore: number | null
  goldSources: {
    laneCreeps: number
    neutrals: number
    killsAndAssists: number
    objectives: number
    breakablesAndUrn: number
    deathLoss: number
  }
  avgUnspentSouls: number | null
  lobbyAvgUnspentSouls: number | null
  permanentBuffsCount: number
  benchPermanentBuffs: number | null
  topBuffs: Array<{ label: string, count: number, totalValue: number }>
  curveComparison: EconomyCurvePoint[]
  summary: string
}

export interface AbilityMaxFirstRanking {
  abilityId: number
  name: string
  image: string
  winRatePct: number
  pickPct: number
  matches: number
  isPlayerChoice: boolean
}

export interface AbilitiesCoachingSection {
  maxedFirstAbilityId: number | null
  maxedFirstName: string | null
  maxedFirstTimeS: number | null
  unlockOrder: Array<{ abilityId: number, name: string, image: string, gameTimeS: number }>
  metaBestMaxFirst: AbilityMaxFirstRanking | null
  maxFirstRankings: AbilityMaxFirstRanking[]
  avgUnspentAp: number | null
  lobbyAvgUnspentAp: number | null
  summary: string
}

export interface DeathMapPoint {
  index: number
  gameTimeS: number
  timeToKillS: number
  phase: 'lane' | 'mid' | 'late'
  killerName: string
  xNorm: number
  yNorm: number
  isBurst: boolean
}

export interface PositioningCoachingSection {
  totalDeaths: number
  benchDeaths: number | null
  avgTimeToKillS: number | null
  burstDeaths: number
  totalDeadTimeS: number
  deadTimeSharePct: number
  deathsByPhase: { lane: number, mid: number, late: number }
  parrySuccess: number
  parryMiss: number
  heroHitRatePct: number | null
  headshotRatePct: number | null
  mapRadius: number | null
  mapImage: string | null
  deathPoints: DeathMapPoint[]
  summary: string
}

export interface MatchCoachingReport {
  topActions: CoachingActionItem[]
  scores: {
    laning: number
    economy: number
    abilities: number
    positioning: number
    build: number
    overall: number
  }
  laning: LaningCoachingSection
  economy: EconomyCoachingSection
  abilities: AbilitiesCoachingSection
  positioning: PositioningCoachingSection
  usedPerformanceCurve: boolean
  usedAbilityStats: boolean
}

export interface BuildEfficiencyBreakdown {
  overallScore: number
  utilityRatioPct: number
  investmentEfficiencyPct: number
  threatCoveragePct: number
  ehpEfficiencyPct: number
  actualEhp: number
  recommendedEhp: number
}

export interface MatchBuildAnalysis {
  matchId: number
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
  allies: Array<{ accountId: number, personaName: string, hero: CatalogHero, netWorth: number }>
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
  efficiencyBreakdown?: BuildEfficiencyBreakdown
  coaching?: MatchCoachingReport
  actualBuild: ActualBuildItem[]
  recommendedBuild: RecommendedItem[]
  purchaseOrder: PurchaseStep[]
  missedHighImpactItems: RecommendedItem[]
  insights: BuildInsight[]
  statsMeta: {
    baselineSampleMatches: number
    matchupSampleMatches: number
    usedMatchupStats: boolean
    usedBucketedEnemyStats?: boolean
    usedFlowStats: boolean
    usedSynergyStats: boolean
    usedWpaStats: boolean
    usedStateWpaStats?: boolean
    usedLaneStats: boolean
    minBadgeUsed: number
    rankTierExpanded?: boolean
    timeWindowExpanded?: boolean
    optimizerRuntimeMs: number
  }
}

export interface MatchRosterPlayer {
  accountId: number
  personaName: string
  avatarUrl: string | null
  team: 0 | 1
  kills: number
  deaths: number
  assists: number
  netWorth: number
  lastHits: number
  itemCount: number
  hero: CatalogHero
}

export interface RankFilterOption {
  badge: number
  tier: number
  label: string
}

export interface MatchRosterResponse {
  matchId: number
  durationS: number
  startTime: number
  winningTeam: 0 | 1
  gameMode: number
  matchRank: ResolvedBadgeInfo | null
  rankOptions: RankFilterOption[]
  players: MatchRosterPlayer[]
}
