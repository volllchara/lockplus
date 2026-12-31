export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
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

export interface RobustZStats {
  median: number
  safeScale: number
  empty: boolean
}

/**
 * Precomputes outlier-resistant location (`median`) and scale (`max(1.4826*MAD, 0.5*1.2533*meanAD)`)
 * once for a reference distribution so multiple values can be scored in O(1) without re-sorting.
 */
export function createRobustZStats(values: readonly number[], minScale: number): RobustZStats {
  if (values.length === 0) {
    return {
      median: 0,
      safeScale: Math.max(minScale, 1e-6),
      empty: true,
    }
  }
  const med = computeMedian(values as number[])
  const absDevs = values.map(v => Math.abs(v - med))
  const madScale = 1.4826 * computeMedian(absDevs)
  const meanAdScale = 1.2533 * computeMean(absDevs)
  // Smooth transition prevents 4x discontinuities when MAD approaches 0 on sparse distributions
  const scale = madScale > 1e-9
    ? Math.max(madScale, 0.5 * meanAdScale)
    : meanAdScale
  const safeScale = Math.max(scale, minScale, 1e-6)
  return { median: med, safeScale, empty: false }
}

export function scoreRobustZ(value: number, stats: RobustZStats, maxAbsZ = 3): number {
  if (stats.empty)
    return 0
  return clamp((value - stats.median) / stats.safeScale, -maxAbsZ, maxAbsZ)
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
  return scoreRobustZ(value, createRobustZStats(values, minScale), maxAbsZ)
}

/**
 * Computes a clamped z-score against a hero/rank benchmark `{ avg, std }`
 * with coefficient-of-variation fallback and semantic `minScale` floor.
 */
export function computeHeroBenchmarkZ(
  value: number,
  bench: { avg: number, std: number | null },
  minScale: number,
  fallbackCv: number,
  sign: 1 | -1 = 1,
  maxAbsZ = 3,
): number {
  const rawStd = bench.std !== null && Number.isFinite(bench.std) && bench.std > 0
    ? bench.std
    : Math.abs(bench.avg) * fallbackCv
  const safeStd = Math.max(rawStd, minScale, 1e-6)
  return clamp((sign * (value - bench.avg)) / safeStd, -maxAbsZ, maxAbsZ)
}
