import { translate } from './i18n'

export interface ChartYTick {
  y: number
  yPct: number
  label: string
  isZero: boolean
  isMinor: boolean
}

export interface ChartXTick {
  minute: number
  x: number
  xPct: number
  label: string
}

export interface ChartPhaseBand {
  label: string
  xPct: number
}

export function buildSymmetricYTicks(params: {
  padY: number
  innerH: number
  height: number
  maxAbs: number
  formatValue: (value: number) => string
}): ChartYTick[] {
  const { padY, innerH, height, maxAbs, formatValue } = params
  const zeroY = padY + innerH * 0.5
  const halfMax = Math.round(maxAbs / 2)
  const rawTicks = [
    {
      y: padY,
      label: `+${formatValue(maxAbs)}`,
      isZero: false,
      isMinor: false,
    },
    {
      y: padY + innerH * 0.25,
      label: `+${formatValue(halfMax)}`,
      isZero: false,
      isMinor: true,
    },
    {
      y: zeroY,
      label: '0',
      isZero: true,
      isMinor: false,
    },
    {
      y: padY + innerH * 0.75,
      label: `-${formatValue(halfMax)}`,
      isZero: false,
      isMinor: true,
    },
    {
      y: padY + innerH,
      label: `-${formatValue(maxAbs)}`,
      isZero: false,
      isMinor: false,
    },
  ]

  return rawTicks.map(tick => ({
    ...tick,
    yPct: (tick.y / height) * 100,
  }))
}

export function buildMinuteXTicks(params: {
  maxMin: number
  width: number
  mapMinuteToX: (minute: number) => number
  endX?: number
}): ChartXTick[] {
  const { maxMin, width, mapMinuteToX, endX } = params
  const xTicks: ChartXTick[] = []
  for (let m = 0; m <= maxMin; m += 5) {
    const x = mapMinuteToX(m)
    xTicks.push({
      minute: m,
      x,
      xPct: (x / width) * 100,
      label: translate('units.minShort', { value: m }),
    })
  }

  const trailingGap = maxMin - (xTicks.at(-1)?.minute ?? 0)
  if (trailingGap >= 4) {
    const x = endX ?? mapMinuteToX(maxMin)
    xTicks.push({
      minute: maxMin,
      x,
      xPct: (x / width) * 100,
      label: translate('units.minShort', { value: maxMin }),
    })
  }
  else if (trailingGap >= 2 && xTicks.length > 1) {
    const x = endX ?? mapMinuteToX(maxMin)
    xTicks[xTicks.length - 1] = {
      minute: maxMin,
      x,
      xPct: (x / width) * 100,
      label: translate('units.minShort', { value: maxMin }),
    }
  }

  return xTicks
}

export function buildPhaseBands(params: {
  maxMinExact: number
  maxMinRounded: number
  width: number
  laneCutoffMin: number
  midCutoffMin: number
  mapMinuteToX: (minute: number) => number
}): ChartPhaseBand[] {
  const { maxMinExact, maxMinRounded, width, laneCutoffMin, midCutoffMin, mapMinuteToX } = params
  const phaseBands: ChartPhaseBand[] = []
  if (maxMinRounded < 10)
    return phaseBands

  const laneX = mapMinuteToX(Math.min(maxMinExact, laneCutoffMin) / 2)
  phaseBands.push({
    label: translate('phases.lane'),
    xPct: (laneX / width) * 100,
  })

  const midEnd = Math.min(maxMinExact, midCutoffMin)
  if (midEnd > laneCutoffMin + 2) {
    const midX = mapMinuteToX((laneCutoffMin + midEnd) / 2)
    phaseBands.push({
      label: translate('phases.mid'),
      xPct: (midX / width) * 100,
    })
  }

  if (maxMinExact > midCutoffMin + 3) {
    const lateX = mapMinuteToX((midCutoffMin + maxMinExact) / 2)
    phaseBands.push({
      label: translate('phases.late'),
      xPct: (lateX / width) * 100,
    })
  }

  return phaseBands
}

export function findNearestChartIndex(
  points: ReadonlyArray<{ x: number, idx: number }>,
  targetX: number,
): number {
  let bestIdx = 0
  let bestDist = Infinity
  for (const pt of points) {
    const dist = Math.abs(pt.x - targetX)
    if (dist < bestDist) {
      bestDist = dist
      bestIdx = pt.idx
    }
  }
  return bestIdx
}

export function resolveChartKeydownIndex(
  key: string,
  currentIdx: number | null,
  count: number,
): number | null {
  if (count < 2)
    return null
  const cur = currentIdx ?? count - 1
  if (key === 'ArrowRight' || key === 'ArrowUp')
    return Math.min(count - 1, cur + 1)
  if (key === 'ArrowLeft' || key === 'ArrowDown')
    return Math.max(0, cur - 1)
  if (key === 'Home')
    return 0
  if (key === 'End')
    return count - 1
  return null
}
