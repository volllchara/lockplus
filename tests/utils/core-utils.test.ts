import { describe, expect, it } from 'vitest'
import { createAbortError, isAbortError, raceWithAbort } from '../../shared/utils/abort'
import { projectWorldToMinimapNorm, resolveMapRadius } from '../../shared/utils/map'
import {
  clamp,
  computeHeroBenchmarkZ,
  computeMad,
  computeMean,
  computeMedian,
  computeRobustZ,
  createRobustZStats,
  lerp,
  scoreRobustZ,
} from '../../shared/utils/math'
import { formatDurationShort, formatMinSec, quantizeMinTimestampDays } from '../../shared/utils/time'

describe('shared/utils/math', () => {
  it('clamps numbers to [min, max]', () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-3, 0, 10)).toBe(0)
    expect(clamp(25, 0, 10)).toBe(10)
  })

  it('computes mean, median, and MAD on empty, odd, and even arrays without mutating input', () => {
    expect(computeMean([])).toBe(0)
    expect(computeMedian([])).toBe(0)
    expect(computeMad([])).toBe(0)

    const odd = [9, 1, 5]
    expect(computeMean(odd)).toBe(5)
    expect(computeMedian(odd)).toBe(5)
    expect(computeMad(odd)).toBe(4)
    expect(odd).toEqual([9, 1, 5])

    const even = [10, 2, 4, 8]
    expect(computeMedian(even)).toBe(6)
    expect(computeMad(even)).toBe(3)
  })

  it('falls back from MAD === 0 to meanAD and minScale in computeRobustZ', () => {
    expect(computeRobustZ(10, [], 1)).toBe(0)
    // Majority zeros -> MAD = 0, meanAD = 2.5 -> 1.2533 * 2.5 = 3.13325
    const z = computeRobustZ(10, [0, 0, 0, 10], 1)
    expect(z).toBeCloseTo(3, 4) // Clamped to maxAbsZ = 3
    // With large minScale floor, score stays bounded
    expect(computeRobustZ(1, [0, 0, 0, 0], 10)).toBeCloseTo(0.1, 5)
  })

  it('precomputes RobustZStats, lerp, and hero benchmark z-scores consistently', () => {
    expect(lerp(10, 20, 0.25)).toBe(12.5)
    const sample = [100, 120, 140, 160, 180]
    const stats = createRobustZStats(sample, 10)
    expect(scoreRobustZ(180, stats)).toBeCloseTo(computeRobustZ(180, sample, 10), 6)
    expect(computeHeroBenchmarkZ(150, { avg: 100, std: 25 }, 10, 0.35)).toBeCloseTo(2, 5)
    expect(computeHeroBenchmarkZ(150, { avg: 100, std: null }, 10, 0.5, -1)).toBeCloseTo(-1, 5)
  })
})

describe('shared/utils/map', () => {
  it('resolves map radius with fallback and projects world coords radially within 0.455', () => {
    expect(resolveMapRadius(null)).toBeGreaterThan(0)
    expect(resolveMapRadius({
      map: { radius: 9500 } as never,
    })).toBe(9500)
    const center = projectWorldToMinimapNorm({ x: 0, y: 0 }, 10000, 4)
    expect(center).toEqual({ xNorm: 0.5, yNorm: 0.5 })
    const corner = projectWorldToMinimapNorm({ x: 10000, y: 10000 }, 10000, 4)
    expect(Math.hypot(corner.xNorm - 0.5, corner.yNorm - 0.5)).toBeLessThanOrEqual(0.4551)
  })
})

describe('shared/utils/time', () => {
  it('formats durations into compact Russian minutes and seconds', () => {
    expect(formatDurationShort(-12)).toBe('0с')
    expect(formatDurationShort(0)).toBe('0с')
    expect(formatDurationShort(44.6)).toBe('45с')
    expect(formatDurationShort(60)).toBe('1м 00с')
    expect(formatDurationShort(125)).toBe('2м 05с')
  })

  it('formats MM:SS and quantizes min timestamps to UTC day start', () => {
    expect(formatMinSec(0)).toBe('0:00')
    expect(formatMinSec(125)).toBe('2:05')
    const ts1 = quantizeMinTimestampDays(14, 1_700_006_400_000)
    const ts2 = quantizeMinTimestampDays(14, 1_700_092_799_000)
    expect(ts1).toBe(ts2)
    expect(ts1 % 86_400).toBe(0)
  })
})

describe('shared/utils/abort', () => {
  it('recognizes AbortError, CanceledError, ERR_CANCELED, and wrapped cause', () => {
    expect(isAbortError(createAbortError())).toBe(true)
    expect(isAbortError({ code: 'ERR_CANCELED' })).toBe(true)
    expect(isAbortError({ name: 'CanceledError' })).toBe(true)
    expect(isAbortError({
      cause: { name: 'AbortError' },
    })).toBe(true)
    expect(isAbortError(new Error('Network failed'))).toBe(false)
    expect(isAbortError(null)).toBe(false)
    expect(isAbortError('AbortError')).toBe(false)
  })

  it('handles raceWithAbort across normal resolution, pre-aborted signal, and mid-flight abort', async () => {
    await expect(raceWithAbort(Promise.resolve(42))).resolves.toBe(42)

    const preAborted = new AbortController()
    preAborted.abort()
    await expect(raceWithAbort(Promise.resolve(1), preAborted.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })

    const midFlight = new AbortController()
    const pending = new Promise<string>(() => {})
    const raced = raceWithAbort(pending, midFlight.signal)
    midFlight.abort()
    await expect(raced).rejects.toMatchObject({ name: 'AbortError' })

    const active = new AbortController()
    await expect(raceWithAbort(Promise.resolve('ok'), active.signal)).resolves.toBe('ok')
  })
})
