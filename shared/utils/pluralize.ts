/**
 * Returns the correct Russian plural form for an integer count.
 * Example: pluralizeRu(3, 'смерть', 'смерти', 'смертей') -> 'смерти'
 */
export function pluralizeRu(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(count)
  if (!Number.isInteger(abs))
    return few

  const mod100 = abs % 100
  const mod10 = abs % 10
  if (mod100 >= 11 && mod100 <= 19)
    return many
  if (mod10 === 1)
    return one
  if (mod10 >= 2 && mod10 <= 4)
    return few
  return many
}

/**
 * Formats a count with its correctly declined Russian noun.
 * Example: formatCountRu(3, 'ранняя смерть', 'ранние смерти', 'ранних смертей') -> '3 ранние смерти'
 */
export function formatCountRu(count: number, one: string, few: string, many: string): string {
  return `${count.toLocaleString('ru-RU')} ${pluralizeRu(count, one, few, many)}`
}
