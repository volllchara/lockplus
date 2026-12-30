export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

export function computeMean(values: number[]): number {
  if (values.length === 0)
    return 0
  let sum = 0
  for (const v of values)
    sum += v
  return sum / values.length
}

export function computeMedian(values: number[]): number {
  if (values.length === 0)
    return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1)
    return sorted[mid]!
  return (sorted[mid - 1]! + sorted[mid]!) / 2
}

/**
 * Computes Median Absolute Deviation (MAD) around the sample median.
 */
export function computeMad(values: number[], medianValue?: number): number {
  if (values.length === 0)
    return 0
  const med = medianValue ?? computeMedian(values)
  const absDevs = values.map(v => Math.abs(v - med))
  return computeMedian(absDevs)
}

/**
 * Computes an outlier-resistant z-score using `1.4826 * MAD` with deterministic fallback to
 * `1.2533 * meanAD` and a per-metric semantic `minScale` floor so sparse distributions
 * (where >= 50% of values are 0 and `MAD === 0`) do not explode to +/-3 sigma.
 */
export function computeRobustZ(
  value: number,
  values: number[],
  minScale: number,
  maxAbsZ = 3,
): number {
  if (values.length === 0)
    return 0
  const med = computeMedian(values)
  const madScale = 1.4826 * computeMad(values, med)
  const meanAbsDev = computeMean(values.map(v => Math.abs(v - med)))
  const meanAdScale = 1.2533 * meanAbsDev
  // Smooth transition prevents 4x discontinuities when MAD approaches 0 on sparse distributions
  const scale = madScale > 1e-9
    ? Math.max(madScale, 0.5 * meanAdScale)
    : meanAdScale
  const safeScale = Math.max(scale, minScale, 1e-6)
  return clamp((value - med) / safeScale, -maxAbsZ, maxAbsZ)
}
