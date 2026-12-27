import type { CatalogItem } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { areItemsInSameUpgradeChain, buildUpgradeGraph } from '../../shared/analyzer/upgrade-chains'

function makeItem(id: number, className: string, componentClasses: string[] = []): CatalogItem {
  return {
    id,
    className,
    name: className,
    slotType: 'weapon',
    tier: 1,
    cost: 800,
    isActive: false,
    shopable: true,
    image: '',
    shopImage: '',
    summary: '',
    componentClasses,
  }
}

describe('upgrade-chains DAG (upgrade-chains.ts)', () => {
  it('computes direct components and transitive ancestors', () => {
    const items: Record<number, CatalogItem> = {
      1: makeItem(1, 'upgrade_t1'),
      2: makeItem(2, 'upgrade_t2', ['upgrade_t1']),
      3: makeItem(3, 'upgrade_t4', ['upgrade_t2']),
      4: makeItem(4, 'upgrade_unrelated'),
    }

    const graph = buildUpgradeGraph(items)
    expect(graph.directComponentsById.get(3)?.map(i => i.id)).toEqual([2])
    expect(Array.from(graph.ancestorsById.get(3)!).sort()).toEqual([1, 2])

    expect(areItemsInSameUpgradeChain(graph, 3, 1)).toBe(true)
    expect(areItemsInSameUpgradeChain(graph, 1, 3)).toBe(true)
    expect(areItemsInSameUpgradeChain(graph, 2, 2)).toBe(true)
    expect(areItemsInSameUpgradeChain(graph, 3, 4)).toBe(false)
  })

  it('guards against cyclic component definitions without infinite recursion', () => {
    const items: Record<number, CatalogItem> = {
      10: makeItem(10, 'upgrade_a', ['upgrade_b']),
      11: makeItem(11, 'upgrade_b', ['upgrade_a']),
    }

    const graph = buildUpgradeGraph(items)
    expect(graph.ancestorsById.get(10)?.has(11)).toBe(true)
    expect(graph.ancestorsById.get(11)?.has(10)).toBe(true)
  })
})
