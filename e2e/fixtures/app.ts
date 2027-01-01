import type { Page } from '@playwright/test'
import type { DeadlockApiMock } from './api-mock'
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect } from '@playwright/test'
import { installDeadlockApiMock } from './api-mock'
import { FIXED_NOW_MS } from './deadlock-data'

export interface RegressionGuards {
  allowConsoleErrors: boolean
  allowUnhandledApi: boolean
  allowNuxt404Log: boolean
}

export const test = base.extend<{
  apiMock: DeadlockApiMock
  guards: RegressionGuards
}>({
  guards: async ({ page: _page }, use) => {
    const guards: RegressionGuards = {
      allowConsoleErrors: false,
      allowUnhandledApi: false,
      allowNuxt404Log: false,
    }
    await use(guards)
  },

  apiMock: async ({ page, guards }, use) => {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    const brokenLocalAssets: string[] = []

    await page.addInitScript((fixedNowMs: number) => {
      // Track real Cumulative Layout Shift across page lifecycle
      const win = window as Window & { __lockplusCls?: number }
      win.__lockplusCls = 0
      try {
        const obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number, hadRecentInput?: boolean }>) {
            if (!entry.hadRecentInput && typeof entry.value === 'number')
              win.__lockplusCls = (win.__lockplusCls ?? 0) + entry.value
          }
        })
        obs.observe({ type: 'layout-shift', buffered: true })
      }
      catch {
        // PerformanceObserver layout-shift not supported
      }
      void fixedNowMs
    }, FIXED_NOW_MS)

    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err))
    })

    page.on('console', (msg) => {
      if (msg.type() === 'error')
        consoleErrors.push(msg.text())
    })

    page.on('response', (res) => {
      const url = res.url()
      if ((url.includes('/game-assets/') || url.includes('/fonts/')) && res.status() >= 400)
        brokenLocalAssets.push(`${res.status()} ${url}`)
    })

    const mock = await installDeadlockApiMock(page)

    await use(mock)

    expect(pageErrors, `Uncaught pageerror(s): ${pageErrors.join(' | ')}`).toEqual([])
    if (!guards.allowConsoleErrors) {
      const unexpectedConsole = consoleErrors.filter(
        text =>
          !text.includes('Failed to load resource: net::ERR_FAILED')
          && !text.includes('status of 404')
          && !text.includes('status of 429')
          && !text.includes('status of 503')
          && !text.includes('status of 504')
          && !(guards.allowNuxt404Log && text.includes('[NUXT_E1005]')),
      )
      expect(unexpectedConsole, `Unexpected console.error(s): ${unexpectedConsole.join(' | ')}`).toEqual([])
    }
    expect(mock.corsViolations, `CORS preflight violations: ${mock.corsViolations.join(' | ')}`).toEqual([])
    if (!guards.allowUnhandledApi)
      expect(mock.unhandledUrls, `Unhandled Deadlock API requests: ${mock.unhandledUrls.join(' | ')}`).toEqual([])
    expect(brokenLocalAssets, `Broken local assets: ${brokenLocalAssets.join(' | ')}`).toEqual([])
  },
})

export { expect }

export async function expectNoHorizontalOverflow(page: Page, contextLabel = '') {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }))
  expect(
    metrics.scrollWidth,
    `Horizontal overflow ${contextLabel}: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1)
}

export async function expectFontsLoaded(page: Page) {
  const loadedFamilies = await page.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.fonts)
      .filter(f => f.status === 'loaded')
      .map(f => f.family.replace(/['"]/g, ''))
  })
  expect(loadedFamilies.some(f => f.includes('IBM Plex Sans'))).toBe(true)
  expect(loadedFamilies.some(f => f.includes('Oswald'))).toBe(true)
}

export async function expectVisibleImagesHealthy(page: Page) {
  await expect.poll(async () => {
    return page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'))
      return imgs
        .filter((img) => {
          const rect = img.getBoundingClientRect()
          const inViewport = rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth
          const shouldBeLoaded = inViewport || img.loading !== 'lazy'
          return rect.width > 0 && rect.height > 0 && shouldBeLoaded && (!img.complete || img.naturalWidth === 0)
        })
        .map(img => img.getAttribute('src') || '(empty src)')
    })
  }, {
    message: 'Visible images failed to load',
    timeout: 5_000,
  }).toEqual([])
}

export async function selectUiOption(page: Page, triggerLabel: string, optionText: string | RegExp) {
  const trigger = page.getByRole('combobox', { name: triggerLabel })
  await expect(trigger).toBeVisible()
  await trigger.click()
  const listbox = page.getByRole('listbox', { name: triggerLabel })
  await expect(listbox).toBeVisible()
  await listbox.getByRole('option', { name: optionText }).first().click()
}

export async function expectNoSvgNaN(page: Page) {
  const badAttrs = await page.evaluate(() => {
    const bad: string[] = []
    const els = document.querySelectorAll('svg *')
    for (const el of els) {
      for (const attr of Array.from(el.attributes)) {
        if (/\bNaN\b/.test(attr.value))
          bad.push(`<${el.tagName} ${attr.name}="${attr.value}">`)
      }
    }
    return bad
  })
  expect(badAttrs, `SVG NaN coordinates found: ${badAttrs.join(', ')}`).toEqual([])
}

export async function getRecordedCls(page: Page): Promise<number> {
  return page.evaluate(() => {
    const win = window as Window & { __lockplusCls?: number }
    return Number((win.__lockplusCls ?? 0).toFixed(4))
  })
}

export async function expectNoRawI18nKeys(page: Page) {
  const leaks = await page.evaluate(() => {
    const rawKeyRe = /\b(?:app|actions|states|ui|units|stages|phases|severity|roles|pillars|verdicts|ranks|rating|http|api|search|match|player|build|threats|coaching|analyzer)\.[a-z]\w*\.\w+(?:\.\w+)*/g
    const text = document.querySelector('main')?.textContent ?? ''
    return Array.from(new Set(text.match(rawKeyRe) ?? []))
  })
  expect(leaks, `Untranslated i18n key(s) found in DOM: ${leaks.join(', ')}`).toEqual([])
}

export async function expectNoAxeViolations(page: Page, options?: { exclude?: string[] }) {
  let builder = new AxeBuilder({ page })
    .withTags([
      'wcag2a',
      'wcag2aa',
      'wcag21aa',
      'wcag22aa',
    ])
  for (const selector of options?.exclude ?? [])
    builder = builder.exclude(selector)

  const results = await builder.analyze()
  const formatted = results.violations.map(v => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 4).map(n => ({
      target: n.target.join(' '),
      summary: n.failureSummary,
    })),
  }))
  expect(formatted, `WCAG 2.1/2.2 AA violations:\n${JSON.stringify(formatted, null, 2)}`).toEqual([])
}
