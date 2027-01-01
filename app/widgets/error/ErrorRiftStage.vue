<script setup lang="ts">
defineProps<{
  statusCode: number
  title: string
}>()

interface RiftPalette {
  bgInset: string
  textPrimary: string
  teamAmber: string
  teamAmberText: string
  teamSapphire: string
  teamSapphireText: string
  soul: string
}

interface RiftParticle {
  t: number
  offset: number
  vx: number
  vy: number
  radius: number
  side: 'amber' | 'sapphire'
  life: number
  maxLife: number
}

interface RiftArc {
  t: number
  side: -1 | 1
  length: number
  angle: number
  life: number
  maxLife: number
  seed: number
}

const SKEW_PCT = 8
const MIN_SPLIT = 16
const MAX_SPLIT = 84
const TEAR_STEPS = 20

const stageRef = ref<HTMLElement | null>(null)
const amberSideRef = ref<HTMLElement | null>(null)
const sapphireSideRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const reducedMotion = ref(false)

let palette: RiftPalette = {
  bgInset: '',
  textPrimary: '',
  teamAmber: '',
  teamAmberText: '',
  teamSapphire: '',
  teamSapphireText: '',
  soul: '',
}

let rafId: number | null = null
let resizeObserver: ResizeObserver | null = null
let lastFrameTime = 0

let stageWidth = 0
let stageHeight = 0
let dpr = 1

let targetSplit = 50
let currentSplit = 50
let targetNx = 0
let targetNy = 0
let currentNx = 0
let currentNy = 0
let lastAppliedNx = 0
let lastAppliedNy = 0
let splitVelocity = 0

const motes: RiftParticle[] = []
const mists: RiftParticle[] = []
const arcs: RiftArc[] = []

function readPaletteFromTokens(el: HTMLElement): RiftPalette {
  const styles = getComputedStyle(el)
  const read = (token: string) => styles.getPropertyValue(token).trim()
  return {
    bgInset: read('--color-bg-inset'),
    textPrimary: read('--color-text-primary'),
    teamAmber: read('--color-team-amber'),
    teamAmberText: read('--color-team-amber-text'),
    teamSapphire: read('--color-team-sapphire'),
    teamSapphireText: read('--color-team-sapphire-text'),
    soul: read('--color-soul'),
  }
}

function tearOffsetPct(t: number, timeS: number): number {
  const staticJagged
    = Math.sin(t * 13.7 + 0.6) * 1.45
      + Math.sin(t * 29.3 + 2.1) * 0.72
      + Math.cos(t * 47.1 - 0.9) * 0.36
  if (reducedMotion.value)
    return staticJagged
  const breathe = Math.sin(t * 9.2 + timeS * 1.7) * 0.55 + Math.cos(t * 21.4 - timeS * 2.4) * 0.25
  return staticJagged + breathe
}

function tearHalfWidthPx(t: number, timeS: number): number {
  const envelope = Math.sin(t * Math.PI) ** 0.55
  const pulse = reducedMotion.value
    ? 0
    : Math.sin(t * 11 - timeS * 3.1) * 2.4
  return 5 + envelope * 11 + pulse
}

function computeSeamPoints(split: number, timeS: number): Array<{ t: number, xPct: number, xPx: number, yPx: number }> {
  const topPct = Math.max(4, Math.min(96, split + SKEW_PCT))
  const bottomPct = Math.max(4, Math.min(96, split - SKEW_PCT))
  const pts: Array<{ t: number, xPct: number, xPx: number, yPx: number }> = []

  for (let i = 0; i <= TEAR_STEPS; i += 1) {
    const t = i / TEAR_STEPS
    const basePct = topPct + (bottomPct - topPct) * t
    const xPct = Math.max(1, Math.min(99, basePct + tearOffsetPct(t, timeS)))
    pts.push({
      t,
      xPct,
      xPx: (xPct / 100) * stageWidth,
      yPx: t * stageHeight,
    })
  }
  return pts
}

function syncClipPaths(pts: Array<{ t: number, xPct: number }>) {
  const seamDown = pts.map(p => `${p.xPct.toFixed(2)}% ${(p.t * 100).toFixed(2)}%`).join(', ')
  if (amberSideRef.value)
    amberSideRef.value.style.clipPath = `polygon(0% 0%, ${seamDown}, 0% 100%)`
  if (sapphireSideRef.value)
    sapphireSideRef.value.style.clipPath = `polygon(${seamDown}, 100% 100%, 100% 0%)`
}

function spawnAtmosphere() {
  if (motes.length < 64) {
    const side: 'amber' | 'sapphire' = Math.random() < 0.5
      ? 'amber'
      : 'sapphire'
    const dir = side === 'amber'
      ? -1
      : 1
    motes.push({
      t: Math.random(),
      offset: (Math.random() - 0.5) * 18,
      vx: dir * (16 + Math.random() * 48) + splitVelocity * 14,
      vy: -(16 + Math.random() * 42),
      radius: 1 + Math.random() * 2.1,
      side,
      life: 0,
      maxLife: 0.8 + Math.random() * 1.1,
    })
  }

  if (mists.length < 22 && Math.random() < 0.32) {
    const side: 'amber' | 'sapphire' = Math.random() < 0.5
      ? 'amber'
      : 'sapphire'
    const dir = side === 'amber'
      ? -1
      : 1
    mists.push({
      t: 0.08 + Math.random() * 0.84,
      offset: (Math.random() - 0.5) * 10,
      vx: dir * (8 + Math.random() * 22),
      vy: -(6 + Math.random() * 18),
      radius: 26 + Math.random() * 42,
      side,
      life: 0,
      maxLife: 1.4 + Math.random() * 1.4,
    })
  }

  if (arcs.length < 6 && Math.random() < 0.08 + Math.min(0.18, Math.abs(splitVelocity) * 0.02)) {
    const side: -1 | 1 = Math.random() < 0.5
      ? -1
      : 1
    arcs.push({
      t: 0.1 + Math.random() * 0.8,
      side,
      length: 34 + Math.random() * 68,
      angle: side < 0
        ? Math.PI + (Math.random() - 0.5) * 1.1
        : (Math.random() - 0.5) * 1.1,
      life: 0,
      maxLife: 0.18 + Math.random() * 0.16,
      seed: Math.random() * 100,
    })
  }
}

function drawMaelstromMist(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ xPx: number, yPx: number }>,
  dt: number,
) {
  for (let i = mists.length - 1; i >= 0; i -= 1) {
    const m = mists[i]!
    m.life += dt
    if (m.life >= m.maxLife) {
      mists.splice(i, 1)
      continue
    }
    m.offset += m.vx * dt
    m.t += (m.vy * dt) / Math.max(1, stageHeight)
    const idx = Math.max(0, Math.min(pts.length - 1, Math.round(m.t * (pts.length - 1))))
    const anchor = pts[idx]!
    const x = anchor.xPx + m.offset
    const y = m.t * stageHeight
    const progress = m.life / m.maxLife
    const alpha = Math.sin(progress * Math.PI) * 0.14
    const color = m.side === 'amber'
      ? palette.teamAmber
      : palette.teamSapphire
    const r = m.radius * (0.7 + progress * 0.6)

    ctx.save()
    ctx.globalAlpha = Math.max(0, alpha)
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r)
    grad.addColorStop(0, color)
    grad.addColorStop(1, 'transparent')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

function drawDimensionalTear(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ t: number, xPx: number, yPx: number }>,
  timeS: number,
) {
  if (pts.length < 2)
    return

  ctx.save()

  const leftEdge: Array<{ x: number, y: number }> = []
  const rightEdge: Array<{ x: number, y: number }> = []

  for (const p of pts) {
    const hw = tearHalfWidthPx(p.t, timeS)
    leftEdge.push({ x: p.xPx - hw, y: p.yPx })
    rightEdge.push({ x: p.xPx + hw, y: p.yPx })
  }

  // Deep abyssal core inside the tear
  ctx.beginPath()
  leftEdge.forEach((p, idx) => {
    if (idx === 0)
      ctx.moveTo(p.x, p.y)
    else
      ctx.lineTo(p.x, p.y)
  })
  for (let i = rightEdge.length - 1; i >= 0; i -= 1) {
    const p = rightEdge[i]!
    ctx.lineTo(p.x, p.y)
  }
  ctx.closePath()
  ctx.globalAlpha = 0.92
  ctx.fillStyle = palette.bgInset
  ctx.fill()

  // Amber burning rim along Hidden King edge
  ctx.globalAlpha = 0.85
  ctx.strokeStyle = palette.teamAmber
  ctx.lineWidth = 2.6
  ctx.shadowColor = palette.teamAmber
  ctx.shadowBlur = 14
  ctx.beginPath()
  leftEdge.forEach((p, idx) => {
    if (idx === 0)
      ctx.moveTo(p.x, p.y)
    else
      ctx.lineTo(p.x, p.y)
  })
  ctx.stroke()

  // Sapphire-silver arcane rim along Archmother edge
  ctx.globalAlpha = 0.88
  ctx.strokeStyle = palette.teamSapphireText
  ctx.lineWidth = 2.6
  ctx.shadowColor = palette.teamSapphire
  ctx.shadowBlur = 14
  ctx.beginPath()
  rightEdge.forEach((p, idx) => {
    if (idx === 0)
      ctx.moveTo(p.x, p.y)
    else
      ctx.lineTo(p.x, p.y)
  })
  ctx.stroke()

  // Inner spirit filament down the fissure core
  ctx.globalAlpha = 0.55
  ctx.strokeStyle = palette.textPrimary
  ctx.lineWidth = 1.2
  ctx.shadowColor = palette.soul
  ctx.shadowBlur = 8
  ctx.beginPath()
  pts.forEach((p, idx) => {
    if (idx === 0)
      ctx.moveTo(p.xPx, p.yPx)
    else
      ctx.lineTo(p.xPx, p.yPx)
  })
  ctx.stroke()

  ctx.restore()
}

function drawArcsAndMotes(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ xPx: number, yPx: number }>,
  dt: number,
) {
  for (let i = arcs.length - 1; i >= 0; i -= 1) {
    const arc = arcs[i]!
    arc.life += dt
    if (arc.life >= arc.maxLife) {
      arcs.splice(i, 1)
      continue
    }
    const idx = Math.max(0, Math.min(pts.length - 1, Math.round(arc.t * (pts.length - 1))))
    const anchor = pts[idx]!
    const alpha = 1 - arc.life / arc.maxLife
    const color = arc.side < 0
      ? palette.teamAmberText
      : palette.teamSapphireText

    ctx.save()
    ctx.globalAlpha = alpha * 0.85
    ctx.strokeStyle = color
    ctx.lineWidth = 1.4
    ctx.shadowColor = color
    ctx.shadowBlur = 8
    ctx.beginPath()
    ctx.moveTo(anchor.xPx, anchor.yPx)
    const segs = 4
    let cx = anchor.xPx
    let cy = anchor.yPx
    for (let s = 1; s <= segs; s += 1) {
      const step = arc.length / segs
      const jitter = Math.sin(arc.seed + s * 4.7) * 0.45
      cx += Math.cos(arc.angle + jitter) * step
      cy += Math.sin(arc.angle + jitter) * step
      ctx.lineTo(cx, cy)
    }
    ctx.stroke()
    ctx.restore()
  }

  for (let i = motes.length - 1; i >= 0; i -= 1) {
    const m = motes[i]!
    m.life += dt
    if (m.life >= m.maxLife) {
      motes.splice(i, 1)
      continue
    }
    m.offset += m.vx * dt
    m.t += (m.vy * dt) / Math.max(1, stageHeight)
    const idx = Math.max(0, Math.min(pts.length - 1, Math.round(m.t * (pts.length - 1))))
    const anchor = pts[idx]!
    const x = anchor.xPx + m.offset
    const y = m.t * stageHeight
    const alpha = Math.sin((m.life / m.maxLife) * Math.PI) * 0.82

    ctx.save()
    ctx.globalAlpha = Math.max(0, alpha)
    ctx.fillStyle = m.side === 'amber'
      ? palette.teamAmberText
      : palette.teamSapphireText
    ctx.shadowColor = m.side === 'amber'
      ? palette.teamAmber
      : palette.teamSapphire
    ctx.shadowBlur = 6
    ctx.beginPath()
    ctx.arc(x, y, m.radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

function drawFrame(now: number, dt: number) {
  const canvas = canvasRef.value
  if (!canvas || stageWidth <= 0 || stageHeight <= 0)
    return
  const ctx = canvas.getContext('2d')
  if (!ctx)
    return

  const timeS = now * 0.001
  const pts = computeSeamPoints(currentSplit, timeS)
  syncClipPaths(pts)

  if (!reducedMotion.value)
    spawnAtmosphere()

  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, stageWidth, stageHeight)

  drawMaelstromMist(ctx, pts, dt)
  drawDimensionalTear(ctx, pts, timeS)
  drawArcsAndMotes(ctx, pts, dt)
  ctx.restore()
}

function tick(now: number) {
  const dt = lastFrameTime > 0
    ? Math.min(0.05, (now - lastFrameTime) / 1000)
    : 0.016
  lastFrameTime = now

  const prevSplit = currentSplit
  const ease = reducedMotion.value
    ? 1
    : 0.1
  currentSplit += (targetSplit - currentSplit) * ease
  splitVelocity = (currentSplit - prevSplit) / Math.max(0.008, dt)

  if (!reducedMotion.value) {
    currentNx += (targetNx - currentNx) * 0.08
    currentNy += (targetNy - currentNy) * 0.08
    if (
      stageRef.value
      && (Math.abs(currentNx - lastAppliedNx) > 1e-4 || Math.abs(currentNy - lastAppliedNy) > 1e-4)
    ) {
      lastAppliedNx = currentNx
      lastAppliedNy = currentNy
      stageRef.value.style.setProperty('--px', currentNx.toFixed(4))
      stageRef.value.style.setProperty('--py', currentNy.toFixed(4))
    }
  }

  drawFrame(now, dt)

  if (!reducedMotion.value || Math.abs(targetSplit - currentSplit) > 0.08) {
    rafId = requestAnimationFrame(tick)
  }
  else {
    rafId = null
  }
}

function startLoop() {
  if (rafId !== null)
    return
  lastFrameTime = performance.now()
  rafId = requestAnimationFrame(tick)
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

function syncCanvasSize() {
  const stage = stageRef.value
  const canvas = canvasRef.value
  if (!stage || !canvas)
    return
  const rect = stage.getBoundingClientRect()
  stageWidth = Math.max(1, Math.round(rect.width))
  stageHeight = Math.max(1, Math.round(rect.height))
  dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(stageWidth * dpr)
  canvas.height = Math.round(stageHeight * dpr)
  drawFrame(performance.now(), 0)
}

function updateSplitFromClient(clientX: number, clientY: number) {
  const stage = stageRef.value
  if (!stage)
    return
  const rect = stage.getBoundingClientRect()
  const relX = (clientX - rect.left) / Math.max(1, rect.width)
  const relY = (clientY - rect.top) / Math.max(1, rect.height)

  targetSplit = Math.max(MIN_SPLIT, Math.min(MAX_SPLIT, relX * 100))
  targetNx = Math.max(-1, Math.min(1, (relX - 0.5) * 2))
  targetNy = Math.max(-1, Math.min(1, (relY - 0.5) * 2))
  startLoop()
}

function handlePointerMove(event: PointerEvent) {
  if (reducedMotion.value)
    return
  updateSplitFromClient(event.clientX, event.clientY)
}

function handlePointerDown(event: PointerEvent) {
  if (reducedMotion.value)
    return
  updateSplitFromClient(event.clientX, event.clientY)
}

function handlePointerLeave() {
  if (reducedMotion.value)
    return
  targetNx = 0
  targetNy = 0
  startLoop()
}

onMounted(() => {
  reducedMotion.value = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  if (stageRef.value)
    palette = readPaletteFromTokens(stageRef.value)
  syncCanvasSize()

  const stage = stageRef.value
  if (stage) {
    stage.addEventListener('pointermove', handlePointerMove)
    stage.addEventListener('pointerdown', handlePointerDown)
    stage.addEventListener('pointerleave', handlePointerLeave)
    resizeObserver = new ResizeObserver(syncCanvasSize)
    resizeObserver.observe(stage)
  }

  if (!reducedMotion.value)
    startLoop()
  else
    drawFrame(performance.now(), 0)
})

onBeforeUnmount(() => {
  stopLoop()
  resizeObserver?.disconnect()
  stageRef.value?.removeEventListener('pointermove', handlePointerMove)
  stageRef.value?.removeEventListener('pointerdown', handlePointerDown)
  stageRef.value?.removeEventListener('pointerleave', handlePointerLeave)
})
</script>

<template>
  <section
    ref="stageRef"
    class="patron-rift"
    aria-labelledby="error-page-title"
  >
    <!-- HIDDEN KING (Chaos / Gilded Decay / Amber) -->
    <div
      ref="amberSideRef"
      class="patron-side patron-side--amber"
      aria-hidden="true"
    >
      <div class="patron-side__wash" />
      <span class="patron-side__sigil patron-side__sigil--amber-outer" />
      <span class="patron-side__sigil patron-side__sigil--amber-chalk" />

      <TeamLogo :team="0" decorative class="patron-side__logo patron-side__logo--amber" />

      <div class="patron-side__code-wrap">
        <span class="patron-side__code patron-side__code--amber">{{ statusCode }}</span>
      </div>
    </div>

    <!-- ARCHMOTHER (Order / Art Deco / Sapphire) -->
    <div
      ref="sapphireSideRef"
      class="patron-side patron-side--sapphire"
      aria-hidden="true"
    >
      <div class="patron-side__deco-ribs" />
      <div class="patron-side__wash patron-side__wash--sapphire" />
      <span class="patron-side__sigil patron-side__sigil--sapphire-inner" />
      <span class="patron-side__sigil patron-side__sigil--sapphire-crest" />

      <TeamLogo :team="1" decorative class="patron-side__logo patron-side__logo--sapphire" />

      <div class="patron-side__code-wrap">
        <span class="patron-side__code patron-side__code--sapphire">{{ statusCode }}</span>
      </div>
    </div>

    <!-- MAELSTROM DIMENSIONAL TEAR CANVAS -->
    <canvas ref="canvasRef" class="patron-rift__canvas" aria-hidden="true" />

    <!-- MINIMAL FOREGROUND OVERLAY -->
    <div class="patron-footer">
      <h1 id="error-page-title" class="patron-footer__title">
        <span class="sr-only">{{ $t('http.stageSrPrefix', { statusCode }) }}</span>{{ title }}
      </h1>
      <div class="patron-footer__actions">
        <slot name="actions" />
      </div>
    </div>
  </section>
</template>

<style lang="scss" scoped>
.patron-rift {
  --px: 0;
  --py: 0;

  position: relative;
  isolation: isolate;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  width: 100%;
  min-height: 100dvh;
  overflow: hidden;
  background: var(--color-bg-inset);

  &__canvas {
    position: absolute;
    inset: 0;
    z-index: 4;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
}

.patron-side {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  user-select: none;

  &--amber {
    z-index: 1;
    clip-path: polygon(0 0, 58% 0, 42% 100%, 0 100%);
    background:
      radial-gradient(
        circle at 24% 38%,
        color-mix(in srgb, var(--color-team-amber) 24%, transparent) 0%,
        transparent 56%
      ),
      linear-gradient(
        135deg,
        color-mix(in srgb, var(--color-team-amber) 14%, var(--color-bg-canvas)) 0%,
        var(--color-bg-canvas) 54%,
        var(--color-bg-inset) 100%
      );
  }

  &--sapphire {
    z-index: 2;
    clip-path: polygon(58% 0, 100% 0, 100% 100%, 42% 100%);
    background:
      radial-gradient(
        circle at 76% 38%,
        color-mix(in srgb, var(--color-team-sapphire) 28%, transparent) 0%,
        transparent 56%
      ),
      radial-gradient(
        circle at 66% 72%,
        var(--color-soul-soft) 0%,
        transparent 48%
      ),
      linear-gradient(
        225deg,
        color-mix(in srgb, var(--color-team-sapphire) 16%, var(--color-bg-inset)) 0%,
        var(--color-bg-canvas) 54%,
        var(--color-bg-inset) 100%
      );
  }

  &__wash {
    position: absolute;
    inset: 0;
    opacity: 0.42;

    @include halftone-wash;

    &--sapphire {
      mask-image: linear-gradient(225deg, var(--color-ink-shadow) 0%, transparent 62%);
    }
  }

  &__deco-ribs {
    position: absolute;
    inset: 0;
    opacity: 0.22;
    background-image: repeating-linear-gradient(
      90deg,
      transparent 0,
      transparent 44px,
      color-mix(in srgb, var(--color-team-sapphire-text) 14%, transparent) 44px,
      color-mix(in srgb, var(--color-team-sapphire-text) 14%, transparent) 45px
    );
    mask-image: linear-gradient(to left, var(--color-ink-shadow) 0%, transparent 72%);
  }

  &__sigil {
    position: absolute;
    mask-repeat: no-repeat;
    mask-position: center;
    mask-size: contain;

    &--amber-outer {
      top: 46%;
      left: 50%;
      width: min(88vw, 680px);
      aspect-ratio: 1;
      background-color: var(--color-team-amber);
      opacity: 0.2;
      mask-image: url('/game-assets/ornaments/brawl-sigil-outer.webp');
      animation: patron-spin-centered 120s linear infinite;
    }

    &--amber-chalk {
      left: 4%;
      bottom: 8%;
      width: 176px;
      height: 176px;
      background-color: var(--color-brass-text);
      opacity: 0.11;
      mask-image: url('/game-assets/ornaments/chalk-occult-2.webp');
      transform: translate3d(calc(var(--px) * -14px), calc(var(--py) * -10px), 0) rotate(-10deg);
    }

    &--sapphire-inner {
      top: 46%;
      left: 50%;
      width: min(76vw, 580px);
      aspect-ratio: 1;
      background-color: var(--color-team-sapphire-text);
      opacity: 0.2;
      mask-image: url('/game-assets/ornaments/brawl-sigil-inner.webp');
      animation: patron-spin-centered 90s linear infinite reverse;
    }

    &--sapphire-crest {
      right: 3%;
      bottom: 6%;
      width: 280px;
      height: 280px;
      background-color: var(--color-soul);
      opacity: 0.13;
      mask-image: url('/game-assets/ornaments/play-sigil-backer.svg');
      transform: translate3d(calc(var(--px) * 14px), calc(var(--py) * 10px), 0);
    }
  }

  &__logo {
    position: absolute;
    top: var(--space-lg);

    &--amber {
      --team-logo-height: clamp(22px, 3.6vw, 40px);

      left: var(--space-lg);
    }

    &--sapphire {
      --team-logo-height: clamp(22px, 3.6vw, 40px);

      right: var(--space-lg);
    }
  }

  &__code-wrap {
    position: absolute;
    inset-inline: 0;
    top: 46%;
    display: grid;
    place-items: center;
    transform: translate3d(calc(var(--px) * 10px), calc(-50% + var(--py) * 8px), 0);
  }

  &__code {
    font-family: var(--font-display);
    font-size: clamp(7.5rem, 26vw, 19rem);
    font-weight: 700;
    line-height: 0.84;
    letter-spacing: 0.04em;

    &--amber {
      color: var(--color-text-primary);
      text-shadow:
        6px 6px 0 var(--color-ink-shadow),
        0 0 42px color-mix(in srgb, var(--color-team-amber) 38%, transparent);
    }

    &--sapphire {
      color: transparent;
      -webkit-text-stroke: 3px var(--color-team-sapphire-text);
      text-shadow:
        0 0 36px color-mix(in srgb, var(--color-team-sapphire) 45%, transparent),
        0 0 12px color-mix(in srgb, var(--color-soul) 28%, transparent);
    }
  }
}

.patron-footer {
  position: relative;
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-sm);
  width: 100%;
  padding: var(--space-xl) var(--space-md) var(--space-lg);
  text-align: center;
  background: linear-gradient(
    to top,
    var(--color-art-well-scrim-strong) 0%,
    var(--color-art-well-scrim-soft) 62%,
    transparent 100%
  );

  &__title {
    @include type-page-title;

    text-shadow: 2px 2px 0 var(--color-ink-shadow);
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
  }
}

@keyframes patron-spin-centered {
  from {
    transform: translate(-50%, -50%) rotate(0deg);
  }

  to {
    transform: translate(-50%, -50%) rotate(360deg);
  }
}
</style>
