import type { CatalogItem } from '../types/deadlock'

export interface UpgradeGraph {
  ancestorsById: Map<number, Set<number>>
  directComponentsById: Map<number, CatalogItem[]>
}

/**
 * Builds the transitive upgrade-component DAG from `CatalogItem.componentClasses`.
 * Used to forbid ancestor/descendant duplicates in final 12-slot builds and to
 * annotate Early -> Late upgrade paths.
 */
export function buildUpgradeGraph(items: Record<number, CatalogItem>): UpgradeGraph {
  const byClass = new Map<string, CatalogItem>()
  for (const item of Object.values(items)) {
    if (!item.disabled && item.shopable)
      byClass.set(item.className, item)
  }

  const directComponentsById = new Map<number, CatalogItem[]>()
  for (const item of Object.values(items)) {
    if (item.componentClasses.length === 0)
      continue
    const comps: CatalogItem[] = []
    for (const cn of item.componentClasses) {
      const comp = byClass.get(cn)
      if (comp)
        comps.push(comp)
    }
    if (comps.length > 0) {
      directComponentsById.set(item.id, comps)
    }
  }

  const ancestorsById = new Map<number, Set<number>>()

  function collectAncestors(id: number, stack = new Set<number>()): Set<number> {
    const cached = ancestorsById.get(id)
    if (cached)
      return cached

    const result = new Set<number>()
    if (stack.has(id))
      return result
    stack.add(id)

    const direct = directComponentsById.get(id) ?? []
    for (const comp of direct) {
      result.add(comp.id)
      const nested = collectAncestors(comp.id, stack)
      for (const ancId of nested) {
        result.add(ancId)
      }
    }

    stack.delete(id)
    ancestorsById.set(id, result)
    return result
  }

  for (const item of Object.values(items)) {
    collectAncestors(item.id)
  }

  return { ancestorsById, directComponentsById }
}

export function areItemsInSameUpgradeChain(
  graph: UpgradeGraph,
  itemA: number,
  itemB: number,
): boolean {
  if (itemA === itemB)
    return true
  const ancA = graph.ancestorsById.get(itemA)
  if (ancA?.has(itemB))
    return true
  const ancB = graph.ancestorsById.get(itemB)
  return Boolean(ancB?.has(itemA))
}
