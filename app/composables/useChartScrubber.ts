import { findNearestChartIndex, resolveChartKeydownIndex } from '~/utils/chart-axes'

export interface ScrubberChartLike<T extends { x: number, idx: number }> {
  width: number
  mapped: readonly T[]
}

/**
 * Shared pointer + keyboard scrubber state for SVG timeline/delta charts.
 */
export function useChartScrubber<T extends { x: number, idx: number }>(
  chart: ComputedRef<ScrubberChartLike<T> | null>,
  resetSource?: () => unknown,
) {
  const activeIdx = ref<number | null>(null)
  const isHovering = ref(false)
  const svgEl = ref<SVGSVGElement | null>(null)
  const clipId = useId()

  if (resetSource) {
    watch(resetSource, () => {
      activeIdx.value = null
    })
  }

  const activePoint = computed<T | null>(() => {
    if (!chart.value)
      return null
    if (activeIdx.value !== null && chart.value.mapped[activeIdx.value])
      return chart.value.mapped[activeIdx.value]!
    return chart.value.mapped.at(-1) ?? null
  })

  function onSvgPointerMove(event: PointerEvent) {
    if (!chart.value || !svgEl.value)
      return
    const rect = svgEl.value.getBoundingClientRect()
    if (rect.width <= 0)
      return
    const svgX = ((event.clientX - rect.left) / rect.width) * chart.value.width
    activeIdx.value = findNearestChartIndex(chart.value.mapped, svgX)
    isHovering.value = true
  }

  function onSvgPointerLeave() {
    isHovering.value = false
  }

  function onChartKeydown(event: KeyboardEvent) {
    const nextIdx = resolveChartKeydownIndex(event.key, activeIdx.value, chart.value?.mapped.length ?? 0)
    if (nextIdx === null)
      return
    event.preventDefault()
    activeIdx.value = nextIdx
    isHovering.value = true
  }

  return {
    activeIdx,
    isHovering,
    svgEl,
    clipId,
    activePoint,
    onSvgPointerMove,
    onSvgPointerLeave,
    onChartKeydown,
  }
}
