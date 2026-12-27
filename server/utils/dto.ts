import type {
  ActualBuildItem,
  BuildInsight,
  CoachingActionItem,
  HeroSummary,
  ItemSummary,
  MatchBuildAnalysis,
  MatchOverviewSummary,
  PurchaseStep,
  RecommendedItem,
} from '~~/shared/types/deadlock'

export function toHeroSummary(hero: HeroSummary): HeroSummary {
  return {
    id: hero.id,
    name: hero.name,
    cardImage: hero.cardImage,
    smallImage: hero.smallImage,
    backgroundImage: hero.backgroundImage,
    accentColor: hero.accentColor ?? null,
  }
}

export function toItemSummary(item: ItemSummary): ItemSummary {
  return {
    id: item.id,
    name: item.name,
    slotType: item.slotType,
    tier: item.tier,
    cost: item.cost,
    isActive: item.isActive,
    image: item.image,
    shopImage: item.shopImage,
    summary: item.summary,
  }
}

function projectRecommendedItem(rec: RecommendedItem): RecommendedItem {
  return {
    ...rec,
    item: toItemSummary(rec.item),
  }
}

function projectActualItem(actual: ActualBuildItem): ActualBuildItem {
  return {
    ...actual,
    item: toItemSummary(actual.item),
  }
}

function projectPurchaseStep(step: PurchaseStep): PurchaseStep {
  return {
    ...step,
    item: toItemSummary(step.item),
    upgradesFrom: step.upgradesFrom
      ? toItemSummary(step.upgradesFrom)
      : null,
  }
}

function projectInsight(insight: BuildInsight): BuildInsight {
  return {
    ...insight,
    suggestedItems: insight.suggestedItems.map(toItemSummary),
  }
}

function projectCoachingAction(action: CoachingActionItem): CoachingActionItem {
  return {
    ...action,
    suggestedItems: action.suggestedItems?.map(toItemSummary),
  }
}

/**
 * Strips internal analyzer fields (`costBonuses`, `kit`, `popularItems`, `ItemCombatStats`,
 * `componentClasses`, `shopFilters`) from HTTP & SSR payloads to keep JSON/hydration compact.
 */
export function projectMatchBuildAnalysis(analysis: MatchBuildAnalysis): MatchBuildAnalysis {
  return {
    ...analysis,
    player: {
      ...analysis.player,
      hero: toHeroSummary(analysis.player.hero),
    },
    enemies: analysis.enemies.map(enemy => ({
      ...enemy,
      hero: toHeroSummary(enemy.hero),
      keyItems: enemy.keyItems.map(toItemSummary),
    })),
    actualBuild: analysis.actualBuild.map(projectActualItem),
    recommendedBuild: analysis.recommendedBuild.map(projectRecommendedItem),
    purchaseOrder: analysis.purchaseOrder.map(projectPurchaseStep),
    missedHighImpactItems: analysis.missedHighImpactItems.map(projectRecommendedItem),
    insights: analysis.insights.map(projectInsight),
    coaching: analysis.coaching
      ? {
          ...analysis.coaching,
          topActions: analysis.coaching.topActions.map(projectCoachingAction),
        }
      : undefined,
  }
}

/**
 * Ensures the match overview DTO remains compact for SSR/HTTP payloads.
 */
export function projectMatchOverview(overview: MatchOverviewSummary): MatchOverviewSummary {
  return {
    ...overview,
    timeline: overview.timeline.map(pt => ({
      minute: pt.minute,
      timeS: pt.timeS,
      team0NetWorth: pt.team0NetWorth,
      team1NetWorth: pt.team1NetWorth,
      netWorthDiff: pt.netWorthDiff,
    })),
    ratings: overview.ratings.map(r => ({
      ...r,
      factors: r.factors.slice(0, 6),
      ruinReasons: r.ruinReasons.slice(0, 4),
    })),
  }
}
