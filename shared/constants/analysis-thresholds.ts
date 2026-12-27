import type {
  PlayerRatingGrade,
  PlayerRatingPillarKey,
  PlayerRoleProfile,
} from '../types/deadlock'

export const LANE_PHASE_CUTOFF_S = 540
export const MID_PHASE_CUTOFF_S = 1200

export const LANE_PHASE_CUTOFF_MIN = LANE_PHASE_CUTOFF_S / 60
export const MID_PHASE_CUTOFF_MIN = MID_PHASE_CUTOFF_S / 60

export const INVESTMENT_DEAD_ZONE_MIN = 3200
export const INVESTMENT_SPIKE_4800 = 4800
export const INVESTMENT_SPIKE_16000 = 16000
export const INVESTMENT_MAX_TRACK_SOULS = 28800

export const BURST_DEATH_TTK_S = 3.5
export const BURST_DEATH_WARN_COUNT = 3
export const UNSPENT_AP_WARN = 2.5

export const MIN_CURVE_POINT_SAMPLES = 10
export const DEFAULT_MAP_RADIUS = 10752
export const MIN_PLAYER_BASELINE_MATCHES = 10
export const MIN_IMBUE_MATCHES = 45
export const MIN_ABILITY_TREE_MATCHES = 60
export const ITEM_CHURN_LOST_SOULS_WARN = 2000
export const ITEM_CHURN_SOLD_COUNT_WARN = 3
export const FALLOFF_MAX_WARN_PCT = 38
export const FALLOFF_MIN_HITS = 150
export const PARRY_MISS_WARN_COUNT = 4
export const CORRUPTED_UPGRADE_INFO_BIT = 1 << 23

export const FALLBACK_HERO_BASE_HP = 650
export const FALLBACK_HERO_HP_PER_LEVEL = 38

export const SUMMARY_DAMAGE_SOURCE_NAMES: ReadonlySet<string> = new Set(['Bullet', 'Ability', 'Melee'])
export const FOUNTAIN_REGEN_SOURCE = 'modifier_citadel_in_fountain'

export const HARD_CC_NAMES: Record<string, string> = {
  Citadel_Graph_CrowdControl_Stun: 'Оглушение (Stun)',
  Citadel_Graph_CrowdControl_Silence: 'Безмолвие (Silence)',
  Citadel_Graph_CrowdControl_Root: 'Оцепенение (Root)',
  Citadel_Graph_CrowdControl_Fear: 'Страх (Fear)',
  Citadel_Graph_CrowdControl_Sleep: 'Сон (Sleep)',
  Citadel_Graph_CrowdControl_Disarm: 'Обезоруживание (Disarm)',
  Citadel_Graph_CrowdControl_Tether: 'Привязка (Tether)',
}

export const SOFT_CC_NAMES: Record<string, string> = {
  Citadel_Graph_CrowdControl_Slow: 'Замедление (Slow)',
}

/** Match Overview & S+..F Rating thresholds. */
export const PRE_OBJECTIVE_DEATH_WINDOW_S = 45
export const MID_BOSS_DEATH_WINDOW_S = 70
export const SAFE_TO_LEAVE_GRACE_S = 60
export const ABANDON_FINAL_BUFFER_S = 60
export const HERO_BENCHMARK_MIN_MATCHES = 30
export const OVERVIEW_BENCHMARK_TIMEOUT_MS = 2800

export const RATING_SCORE_BASE = 56
export const RATING_SCORE_SPREAD = 16
export const RATING_INTER_PILLAR_CORR = 0.3

export const MVP_MIN_SCORE = 65
export const SVP_MIN_SCORE = 62
export const SVP_MIN_TEAM_DELTA = 8

export const RUINER_MAX_SCORE = 48
export const RUINER_MAX_TEAM_DELTA = -7
export const RUINER_OUTLIER_MAX_SCORE = 50
export const RUINER_OUTLIER_TEAM_DELTA = -9
export const RUINER_MIN_TRIGGERS = 2
export const RUINER_DEAD_TIME_SHARE_PCT = 15
export const RUINER_DEAD_TIME_TEAM_MULT = 1.35
export const RUINER_LANE_DIFF_THRESHOLD = -900
export const RUINER_LANE_EARLY_DEATHS = 2
export const RUINER_LOW_DAMAGE_SHARE_PCT = 12
export const RUINER_LOW_KP_PCT = 35
export const RUINER_LOW_BOSS_SHARE_PCT = 8
export const RUINER_ECONOMY_TEAM_RATIO = 0.84
export const RUINER_DEATH_LOSS_MIN = 1000
export const RUINER_DEATH_LOSS_TEAM_MULT = 1.4
export const RUINER_UNSPENT_EXCESS = 800
export const RUINER_FEED_MIN_DEATHS = 6

export const RATING_GRADE_THRESHOLDS: ReadonlyArray<{ minScore: number, grade: PlayerRatingGrade }> = [
  { minScore: 90, grade: 'S+' },
  { minScore: 84, grade: 'S' },
  { minScore: 79, grade: 'S-' },
  { minScore: 74, grade: 'A+' },
  { minScore: 69, grade: 'A' },
  { minScore: 64, grade: 'A-' },
  { minScore: 59, grade: 'B+' },
  { minScore: 54, grade: 'B' },
  { minScore: 49, grade: 'B-' },
  { minScore: 44, grade: 'C+' },
  { minScore: 39, grade: 'C' },
  { minScore: 34, grade: 'C-' },
  { minScore: 26, grade: 'D' },
  { minScore: 0, grade: 'F' },
]

export const RATING_ROLE_WEIGHTS: Record<PlayerRoleProfile, Record<PlayerRatingPillarKey, number>> = {
  carry: {
    laning: 0.14,
    economy: 0.24,
    combat: 0.28,
    utility: 0.06,
    objectives: 0.12,
    survival: 0.16,
  },
  frontline: {
    laning: 0.12,
    economy: 0.14,
    combat: 0.18,
    utility: 0.26,
    objectives: 0.12,
    survival: 0.18,
  },
  support: {
    laning: 0.12,
    economy: 0.12,
    combat: 0.16,
    utility: 0.32,
    objectives: 0.10,
    survival: 0.18,
  },
  balanced: {
    laning: 0.14,
    economy: 0.18,
    combat: 0.22,
    utility: 0.16,
    objectives: 0.12,
    survival: 0.18,
  },
}

/** Fallback coefficient of variation (`std / avg`) when upstream benchmark provides averages without `std`. */
export const HERO_BENCHMARK_FALLBACK_CV = {
  netWorthPerMin: 0.22,
  playerDamagePerMin: 0.36,
  bossDamagePerMin: 0.65,
  deathsPerMin: 0.50,
  damagePerSoul: 0.32,
  mitigatedPerMin: 0.55,
  teammateHealingPerMin: 0.75,
  healPreventedPerMin: 0.80,
} as const
