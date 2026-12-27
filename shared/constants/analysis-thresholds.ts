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

export const FALLBACK_HERO_BASE_HP = 650
export const FALLBACK_HERO_HP_PER_LEVEL = 38

export const SUMMARY_DAMAGE_SOURCE_NAMES: ReadonlySet<string> = new Set(['Bullet', 'Ability', 'Melee'])
export const FOUNTAIN_REGEN_SOURCE = 'modifier_citadel_in_fountain'
