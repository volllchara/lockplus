import { describe, expect, it } from 'vitest'
import {
  buildMinuteXTicks,
  buildPhaseBands,
  buildSymmetricYTicks,
  findNearestChartIndex,
  resolveChartKeydownIndex,
} from '../../app/utils/chart-axes'

describe('buildSymmetricYTicks', () => {
  it('builds 5 symmetric ticks with minor flags on quarter marks', () => {
    const ticks = buildSymmetricYTicks({
      padY: 10,
      innerH: 180,
      zeroY: 100,
      height: 200,
      maxAbs: 8000,
      formatValue: v => `${v}`,
    })

    expect(ticks).toHaveLength(5)
    expect(ticks.map(t => t.label)).toEqual([
      '+8000',
      '+4000',
      '0',
      '-4000',
      '-8000',
    ])
    expect(ticks.map(t => t.isMinor)).toEqual([false, true, false, true, false])
    expect(ticks.map(t => t.isZero)).toEqual([false, false, true, false, false])
    expect(ticks[2]?.yPct).toBe(50)
  })
})

describe('buildMinuteXTicks', () => {
  const mapX = (m: number, maxMin: number) => 10 + (m / maxMin) * 780

  it('keeps 5m cadence when maxMin is a multiple of 5 or trailingGap is 1', () => {
    expect(buildMinuteXTicks({
      maxMin: 30,
      width: 800,
      mapMinuteToX: m => mapX(m, 30),
    }).map(t => t.minute))
      .toEqual([0, 5, 10, 15, 20, 25, 30])
    expect(buildMinuteXTicks({
      maxMin: 31,
      width: 800,
      mapMinuteToX: m => mapX(m, 31),
    }).map(t => t.minute))
      .toEqual([0, 5, 10, 15, 20, 25, 30])
  })

  it('replaces last tick when trailingGap is 2 or 3 and multiple ticks exist', () => {
    expect(buildMinuteXTicks({
      maxMin: 32,
      width: 800,
      mapMinuteToX: m => mapX(m, 32),
    }).map(t => t.minute))
      .toEqual([0, 5, 10, 15, 20, 25, 32])
    expect(buildMinuteXTicks({
      maxMin: 33,
      width: 800,
      mapMinuteToX: m => mapX(m, 33),
    }).map(t => t.minute))
      .toEqual([0, 5, 10, 15, 20, 25, 33])
  })

  it('appends final tick when trailingGap is 4', () => {
    expect(buildMinuteXTicks({
      maxMin: 34,
      width: 800,
      mapMinuteToX: m => mapX(m, 34),
    }).map(t => t.minute))
      .toEqual([0, 5, 10, 15, 20, 25, 30, 34])
  })

  it('does not overwrite 0m tick on very short matches with trailingGap 2 or 3', () => {
    expect(buildMinuteXTicks({
      maxMin: 3,
      width: 800,
      mapMinuteToX: m => mapX(m, 3),
    }).map(t => t.minute))
      .toEqual([0])
    expect(buildMinuteXTicks({
      maxMin: 4,
      width: 800,
      mapMinuteToX: m => mapX(m, 4),
    }).map(t => t.minute))
      .toEqual([0, 4])
  })

  it('uses explicit endX for the final tick when provided', () => {
    const ticks = buildMinuteXTicks({
      maxMin: 34,
      width: 800,
      mapMinuteToX: m => m * 20,
      endX: 794,
    })
    expect(ticks.at(-1)?.x).toBe(794)
  })
})

describe('buildPhaseBands', () => {
  it('returns empty array when match is shorter than 10 minutes', () => {
    expect(buildPhaseBands({
      maxMinExact: 9,
      maxMinRounded: 9,
      width: 800,
      laneCutoffMin: 9,
      midCutoffMin: 20,
      mapMinuteToX: m => m * 10,
    })).toEqual([])
  })

  it('includes Линия, Мид, and Лейт bands for full matches', () => {
    const bands = buildPhaseBands({
      maxMinExact: 30,
      maxMinRounded: 30,
      width: 800,
      laneCutoffMin: 9,
      midCutoffMin: 20,
      mapMinuteToX: m => m * 20,
    })
    expect(bands.map(b => b.label)).toEqual(['Линия', 'Мид', 'Лейт'])
  })
})

describe('findNearestChartIndex', () => {
  it('finds index of closest point by x coordinate', () => {
    const pts = [
      { idx: 0, x: 10 },
      { idx: 1, x: 50 },
      { idx: 2, x: 90 },
    ]
    expect(findNearestChartIndex(pts, 44)).toBe(1)
    expect(findNearestChartIndex(pts, 75)).toBe(2)
  })
})

describe('resolveChartKeydownIndex', () => {
  it('handles arrow keys, Home, End, and clamping', () => {
    expect(resolveChartKeydownIndex('ArrowRight', 1, 5)).toBe(2)
    expect(resolveChartKeydownIndex('ArrowUp', 4, 5)).toBe(4)
    expect(resolveChartKeydownIndex('ArrowLeft', 2, 5)).toBe(1)
    expect(resolveChartKeydownIndex('ArrowDown', 0, 5)).toBe(0)
    expect(resolveChartKeydownIndex('Home', 3, 5)).toBe(0)
    expect(resolveChartKeydownIndex('End', 1, 5)).toBe(4)
    expect(resolveChartKeydownIndex('ArrowLeft', null, 5)).toBe(3)
    expect(resolveChartKeydownIndex('Enter', 1, 5)).toBeNull()
    expect(resolveChartKeydownIndex('ArrowRight', 0, 1)).toBeNull()
  })
})
