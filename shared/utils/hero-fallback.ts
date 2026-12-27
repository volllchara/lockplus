import type { CatalogHero } from '../types/deadlock'
import { DEFAULT_HERO_COST_BONUSES } from '../analyzer/investments'

export function createFallbackHero(heroId: number): CatalogHero {
  return {
    id: heroId,
    className: `hero_${heroId}`,
    name: `Hero #${heroId}`,
    heroType: null,
    cardImage: '',
    smallImage: '',
    verticalImage: '',
    backgroundImage: '',
    nameSvg: null,
    accentColor: null,
    costBonuses: DEFAULT_HERO_COST_BONUSES,
  }
}
