import { describe, expect, it } from 'vitest'
import { formatCountRu, pluralizeRu } from '../../shared/utils/pluralize'

describe('pluralizeRu', () => {
  it('selects correct Russian forms for 0, 1, 2-4, 5-20, 21-25, and teens', () => {
    const cases: Array<[number, string]> = [
      [0, 'смертей'],
      [1, 'смерть'],
      [2, 'смерти'],
      [3, 'смерти'],
      [4, 'смерти'],
      [5, 'смертей'],
      [11, 'смертей'],
      [12, 'смертей'],
      [14, 'смертей'],
      [19, 'смертей'],
      [20, 'смертей'],
      [21, 'смерть'],
      [22, 'смерти'],
      [24, 'смерти'],
      [25, 'смертей'],
      [101, 'смерть'],
      [111, 'смертей'],
    ]

    for (const [n, expected] of cases) {
      expect(pluralizeRu(n, 'смерть', 'смерти', 'смертей')).toBe(expected)
    }
  })

  it('handles decimals and negative integers', () => {
    expect(pluralizeRu(1.5, 'смерть', 'смерти', 'смертей')).toBe('смерти')
    expect(pluralizeRu(-3, 'слот', 'слота', 'слотов')).toBe('слота')
  })

  it('formats count with declined phrase', () => {
    expect(formatCountRu(3, 'ранняя смерть', 'ранние смерти', 'ранних смертей')).toBe('3 ранние смерти')
    expect(formatCountRu(1, 'цель', 'цели', 'целей')).toBe('1 цель')
    expect(formatCountRu(7, 'слот', 'слота', 'слотов')).toBe('7 слотов')
  })
})
