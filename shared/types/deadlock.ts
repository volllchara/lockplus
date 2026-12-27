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
  soul: string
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
  teamAmber: string
  teamSapphire: string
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

export interface HeroSummary {
  id: number
  name: string
  cardImage: string
  smallImage: string
  backgroundImage: string
  accentColor?: string | null
}

export interface CatalogHero extends HeroSummary {
  className: string
  heroType: string | null
  verticalImage: string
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

export interface ItemSummary {
  id: number
  name: string
  slotType: ItemSlotType
  tier: number
  cost: number
  isActive: boolean
  image: string
  shopImage: string
  summary: string
}

export interface CatalogItem extends ItemSummary {
  className: string
  shopable: boolean
  componentClasses: string[]
  shopFilters?: string[]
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

export interface CatalogMapObjectiveMarker {
  key: string
  team: 0 | 1
  kind: 'core' | 'guardian' | 'walker'
  xNorm: number
  yNorm: number
}

export interface CatalogMapInfo {
  radius: number
  midImage: string
  objectiveMarkers?: CatalogMapObjectiveMarker[]
  teamCoreYNorm?: [number, number]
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
  isCorrupted?: boolean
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
  goldNeutralCreepOrbs?: number
  goldPlayer: number
  goldPlayerOrbs?: number
  goldAssists: number
  goldPlayerIncludesAssists?: boolean
  goldBoss: number
  goldBossOrb?: number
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
  killerPos?: { x: number, y: number, z: number } | null
}

export interface MatchPlayerBuffSummary {
  type: string
  count: number
  isPermanent: boolean
  totalStatValue: number
}

export interface MatchPlayerCustomStats {
  unspentGoldMinutes: number
  unspentApMinutes: number
  parrySuccess: number
  parryMiss: number
  heroHitRatePct: number | null
  headshotRatePct: number | null
  falloffNo?: number
  falloffPartial?: number
  falloffMax?: number
  tempPowerUps?: number
  goldPowerUps?: number
  comebackGold?: number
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
  teamClaimed: 0 | 1 | null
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
  objectives?: MatchObjectiveEvent[]
  midBoss?: MatchMidBossEvent[]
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
  killsAvg?: number
  assistsAvg?: number
  creepKillsAvg: number
  creepKillsStd?: number
  neutralKillsAvg: number
  neutralKillsStd?: number
  deniesAvg: number
  deniesStd?: number
  playerDamageAvg: number
  playerDamageStd?: number
  bossDamageAvg: number
  bossDamageStd?: number
  bossKillsAvg?: number
  deathsAvg: number
  deathsStd?: number
  playerHealingAvg?: number
  goldLaneCreepAvg: number
  goldLaneCreepOrbsAvg?: number
  goldNeutralCreepAvg: number
  goldNeutralCreepOrbsAvg?: number
  goldPlayerAvg?: number
  goldPlayerOrbsAvg?: number
  goldBreakableAvg: number
  goldTreasureAvg?: number
  goldBossAvg: number
  goldBossOrbAvg?: number
  goldDeathLossAvg?: number
  goldDeniedAvg?: number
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

export interface PlayerMetricPercentiles {
  avg: number | null
  std: number | null
  p10: number | null
  p25: number | null
  p50: number | null
  p75: number | null
  p90: number | null
}

export interface PlayerHeroMetricsBenchmarks {
  accuracy?: PlayerMetricPercentiles | null
  critShotRate?: PlayerMetricPercentiles | null
  permanentBuffsPerMin?: PlayerMetricPercentiles | null
  firstPermanentBuffTimeS?: PlayerMetricPercentiles | null
}

export interface BuffAnalyticsSummary {
  avgPermanentBuffs: number | null
  avgTempBuffs: number | null
  avgFirstPermanentBuffTimeS: number | null
  matches: number
}

export interface AbilityOrderTreeEntry {
  abilities: number[]
  avgUpgradeTimeS: number
  wins: number
  losses: number
  matches: number
}

export interface ImbuedAbilityStatEntry {
  itemId: number
  abilityId: number
  wins: number
  losses: number
  matches: number
}

export interface LaneMatchupBenchmark {
  matchesPlayed: number
  sampleMatches: number
  sampleTimeS: number
  expectedNetWorthDiff: number
  expectedNetWorthDiffStd: number | null
}

export interface PlayerHeroBaseline {
  matchesPlayed: number
  wins: number
  winRatePct: number
  avgNetworthPerMin: number
  avgDeathsPerMin: number
  avgObjDamagePerMin: number
  avgDamagePerMin: number
  avgDamagePerSoul: number
  avgAccuracyPct: number | null
  avgCritRatePct: number | null
  avgPermanentBuffsPerMin: number | null
  mvpRatePct: number | null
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

export interface RecommendedItem<TItem extends ItemSummary = ItemSummary> {
  item: TItem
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

export interface PurchaseStep<TItem extends ItemSummary = ItemSummary> {
  step: number
  item: TItem
  stage: PurchaseStepStage
  action: PurchaseStepAction
  role: SlotRole
  incrementalCost: number
  cumulativeSouls: number
  upgradesFrom: TItem | null
  upgradesInto: string | null
  replacesTempItem: string | null
  wasBought: boolean
  boughtAtS: number | null
  reason: string
}

export interface ActualBuildItem<TItem extends ItemSummary = ItemSummary> {
  item: TItem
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
  suggestedItems: ItemSummary[]
}

export type CoachingDimensionKey = 'laning' | 'economy' | 'combat' | 'abilities' | 'positioning' | 'build'

export interface CoachingHabitContext {
  kind: 'recurring' | 'isolated'
  label: string
}

export interface CoachingActionItem {
  id: string
  dimension: CoachingDimensionKey
  priority: ThreatSeverity
  title: string
  evidence: string
  recommendation: string
  impactLabel: string
  iconKey?: keyof DeadlockSemanticIcons
  suggestedItems?: ItemSummary[]
  habitContext?: CoachingHabitContext
}

export interface LaningCoachingSection {
  laneName: string
  laneOpponents: string[]
  laneSwapped?: boolean
  netWorthAt9m: number | null
  laneDiffAt9m: number | null
  expectedMatchupDiff?: number | null
  benchNetWorthAt9m: number | null
  laneGoldAt9m?: number | null
  benchLaneGoldAt9m?: number | null
  creepKillsAt9m: number | null
  benchCreepKillsAt9m?: number | null
  possibleCreepsAt9m: number | null
  csEfficiencyPct: number | null
  deniesAt9m: number | null
  earlyDeaths: number
  guardianOutcome?: 'destroyed_first' | 'lost_first' | 'intact' | null
  guardianEventTimeS?: number | null
  verdict: 'won' | 'even' | 'lost'
  summary: string
}

export interface EconomyCurvePoint {
  minute: number
  playerNw: number
  benchNw: number | null
  diff: number | null
}

export interface EconomySourceDiagnosis {
  source: 'lane' | 'neutrals' | 'objectives' | 'breakables' | 'kills' | 'deathLoss'
  label: string
  playerValue: number
  benchValue: number
  diff: number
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
  sourceDiagnoses?: EconomySourceDiagnosis[]
  phaseTrend?: 'snowball' | 'fell_off' | 'comeback' | 'steady' | null
  laneToMidDelta?: number | null
  avgUnspentSouls: number | null
  lobbyAvgUnspentSouls: number | null
  permanentBuffsCount: number
  benchPermanentBuffs: number | null
  tempBuffsCount?: number
  benchTempBuffs?: number | null
  itemChurnSoldCount?: number
  itemChurnLostSouls?: number
  topBuffs: Array<{ label: string, count: number, totalValue: number }>
  curveComparison: EconomyCurvePoint[]
  summary: string
}

export interface CombatCoachingSection {
  playerDamage: number
  benchPlayerDamage: number | null
  damageSharePct: number
  damagePerSoul: number
  bossDamage: number
  benchBossDamage: number | null
  bossDamageSharePct: number
  teamBossDamage: number
  killParticipationPct: number
  kills: number
  assists: number
  playerHealing: number
  teammateHealing: number
  heroHitRatePct: number | null
  accuracyPercentile: number | null
  headshotRatePct: number | null
  critPercentile: number | null
  maxFalloffPct: number | null
  falloffApplicable: boolean
  parrySuccess: number
  parryMiss: number
  midBossKillsAlly: number
  midBossKillsEnemy: number
  midBossStolenByEnemy: number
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

export interface ImbueAuditItem {
  itemId: number
  itemName: string
  playerAbilityId: number
  playerAbilityName: string
  playerWinRatePct: number | null
  bestAbilityId: number
  bestAbilityName: string
  bestWinRatePct: number
  bestPickPct: number
  wrGapPct: number
}

export interface AbilitiesCoachingSection {
  maxedFirstAbilityId: number | null
  maxedFirstName: string | null
  maxedFirstTimeS: number | null
  unlockOrder: Array<{ abilityId: number, name: string, image: string, gameTimeS: number }>
  recommendedUnlockOrder?: Array<{ abilityId: number, name: string, image: string }>
  unlockOrderMatchesMeta?: boolean | null
  metaBestMaxFirst: AbilityMaxFirstRanking | null
  maxFirstRankings: AbilityMaxFirstRanking[]
  imbueAudits?: ImbueAuditItem[]
  avgUnspentAp: number | null
  lobbyAvgUnspentAp: number | null
  summary: string
}

export type DeathZoneKind = 'ally_side' | 'mid_zone' | 'enemy_side'

export interface DeathMapPoint {
  index: number
  gameTimeS: number
  timeToKillS: number
  phase: 'lane' | 'mid' | 'late'
  killerName: string
  xNorm: number
  yNorm: number
  isBurst: boolean
  zone?: DeathZoneKind
  beforeEnemyMidBoss?: boolean
}

export interface PositioningCoachingSection {
  totalDeaths: number
  benchDeaths: number | null
  avgTimeToKillS: number | null
  burstDeaths: number
  totalDeadTimeS: number
  deadTimeSharePct: number
  deathsByPhase: { lane: number, mid: number, late: number }
  deathsOnEnemyHalf?: number
  deathsBeforeEnemyMidBoss?: number
  parrySuccess: number
  parryMiss: number
  heroHitRatePct: number | null
  headshotRatePct: number | null
  mapRadius: number | null
  mapImage: string | null
  mapObjectives?: CatalogMapObjectiveMarker[]
  deathPoints: DeathMapPoint[]
  summary: string
}

export interface MatchCoachingReport {
  isBrawlMode?: boolean
  topActions: CoachingActionItem[]
  scores: {
    laning: number
    economy: number
    combat: number
    abilities: number
    positioning: number
    build: number
    overall: number
  }
  laning: LaningCoachingSection
  economy: EconomyCoachingSection
  combat: CombatCoachingSection
  abilities: AbilitiesCoachingSection
  positioning: PositioningCoachingSection
  playerBaseline?: PlayerHeroBaseline | null
  usedPerformanceCurve: boolean
  usedAbilityStats: boolean
  usedPlayerBaseline?: boolean
  usedBuffStats?: boolean
  usedMetricsBenchmarks?: boolean
  usedLaneMatchup?: boolean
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
    hero: HeroSummary
  }
  enemies: Array<{
    accountId: number
    personaName: string
    hero: HeroSummary
    netWorth: number
    kills: number
    deaths: number
    assists: number
    keyItems: ItemSummary[]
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
  hero: HeroSummary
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
  matchMode: number
  matchRank: ResolvedBadgeInfo | null
  rankOptions: RankFilterOption[]
  players: MatchRosterPlayer[]
}
