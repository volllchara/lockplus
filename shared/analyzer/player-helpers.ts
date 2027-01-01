import type {
  ItemSlotType,
  MatchPlayer,
  MatchPlayerStatSnapshot,
} from '../types/deadlock'
import { translateAnalyzer } from '../i18n'

export function getSlotLabel(slot: ItemSlotType): string {
  return translateAnalyzer(`slots.${slot}`)
}

/**
 * Finds the nearest snapshots at or before (`lower`) and at or after (`upper`) `targetS`.
 */
export function findBracketingSnapshots(
  snapshots: readonly MatchPlayerStatSnapshot[],
  targetS: number,
): { lower: MatchPlayerStatSnapshot | null, upper: MatchPlayerStatSnapshot | null } {
  let lower: MatchPlayerStatSnapshot | null = null
  let upper: MatchPlayerStatSnapshot | null = null
  for (const s of snapshots) {
    if (s.timeStampS <= targetS && (!lower || s.timeStampS >= lower.timeStampS))
      lower = s
    if (s.timeStampS >= targetS && (!upper || s.timeStampS <= upper.timeStampS))
      upper = s
  }
  return { lower, upper }
}

export function countPermanentBuffs(player: Pick<MatchPlayer, 'buffs'>): number {
  let total = 0
  for (const b of player.buffs ?? []) {
    if (b.isPermanent)
      total += b.count
  }
  return total
}

/**
 * Clips respawn timer to remaining match duration so deaths near match end
 * do not count unelapsed post-match respawn time as tavern downtime.
 */
export function computeEffectiveDeathDurationS(
  death: { gameTimeS: number, deathDurationS: number },
  matchDurationS: number,
): number {
  const remainingS = Math.max(0, matchDurationS - death.gameTimeS)
  return Math.min(Math.max(0, death.deathDurationS), remainingS)
}
