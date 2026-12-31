import type { DeadlockCatalog } from '../types/deadlock'
import { DEFAULT_MAP_RADIUS } from '../constants/analysis-thresholds'

export const MAX_MINIMAP_RADIAL_NORM = 0.455

/**
 * Resolves the positive Deadlock world-space map radius from catalog metadata
 * with deterministic fallback to `DEFAULT_MAP_RADIUS`.
 */
export function resolveMapRadius(catalog?: Pick<DeadlockCatalog, 'map'> | null): number {
  const raw = catalog?.map?.radius
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? raw
    : DEFAULT_MAP_RADIUS
}

/**
 * Projects a Deadlock world `(x, y)` coordinate onto normalized `[0..1]` minimap space
 * with radial clamping inside the circular map boundary (`MAX_MINIMAP_RADIAL_NORM = 0.455`).
 */
export function projectWorldToMinimapNorm(
  pos: { x: number, y: number },
  mapRadius: number,
  precision?: number,
): { xNorm: number, yNorm: number } {
  const safeRadius = mapRadius > 0
    ? mapRadius
    : DEFAULT_MAP_RADIUS
  const rawX = (pos.x + safeRadius) / (2 * safeRadius)
  const rawY = 1 - (pos.y + safeRadius) / (2 * safeRadius)
  const dx = rawX - 0.5
  const dy = rawY - 0.5
  const dist = Math.hypot(dx, dy)
  let xNorm = rawX
  let yNorm = rawY
  if (dist > MAX_MINIMAP_RADIAL_NORM && dist > 0) {
    const scale = MAX_MINIMAP_RADIAL_NORM / dist
    xNorm = 0.5 + dx * scale
    yNorm = 0.5 + dy * scale
  }
  if (precision !== undefined) {
    return {
      xNorm: Number(xNorm.toFixed(precision)),
      yNorm: Number(yNorm.toFixed(precision)),
    }
  }
  return { xNorm, yNorm }
}
