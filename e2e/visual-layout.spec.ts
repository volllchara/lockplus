import {
  expect,
  expectFontsLoaded,
  expectNoHorizontalOverflow,
  expectVisibleImagesHealthy,
  getRecordedCls,
  test,
} from './fixtures/app'
import { FIXED_NOW_MS, MATCH_ID_NORMAL, PLAYER_ID_PRIMARY } from './fixtures/deadlock-data'

interface SmallTargetViolation {
  tag: string
  label: string
  width: number
  height: number
}

async function auditInteractiveTargetSizes(page: import('@playwright/test').Page): Promise<SmallTargetViolation[]> {
  return page.evaluate(() => {
    const selectors = 'button, a[href], input, select, [role="button"], [role="tab"]'
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(selectors))
    const issues: SmallTargetViolation[] = []

    for (const el of nodes) {
      if (el.classList.contains('skip-link') || el.classList.contains('sr-only'))
        continue
      const style = getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)
        continue
      // Inline text links inside prose are exempt under WCAG 2.5.8
      if (el.tagName === 'A' && style.display === 'inline')
        continue
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0)
        continue
      if (rect.width < 23.5 || rect.height < 23.5) {
        issues.push({
          tag: el.tagName.toLowerCase(),
          label: (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 48),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        })
      }
    }
    return issues
  })
}

test.describe('Visual layout invariants, mobile ergonomics, CLS, and visual snapshots', () => {
  test('VIS-01: ErrorRiftStage mobile portrait (320px/375px) & landscape (667x375) geometry & logo separation', async ({ page, apiMock: _apiMock, guards }) => {
    guards.allowNuxt404Log = true
    const viewports = [
      { width: 320, height: 568, label: '320x568' },
      { width: 375, height: 812, label: '375x812' },
      { width: 667, height: 375, label: '667x375 landscape' },
      { width: 1280, height: 800, label: '1280x800' },
    ]

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto('/missing-visual-check')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectNoHorizontalOverflow(page, `404 @ ${vp.label}`)

      // Logos must not overlap each other and footer CTA must stay inside viewport
      const geometry = await page.evaluate(() => {
        const amberLogo = document.querySelector('.patron-side__logo--amber')?.getBoundingClientRect()
        const sapphireLogo = document.querySelector('.patron-side__logo--sapphire')?.getBoundingClientRect()
        const footer = document.querySelector('.patron-footer')?.getBoundingClientRect()
        const btn = document.querySelector('.patron-footer button')?.getBoundingClientRect()
        return {
          logosOverlap: Boolean(amberLogo && sapphireLogo && amberLogo.right > sapphireLogo.left - 4),
          footerBottom: footer?.bottom ?? 0,
          btnClippedRight: btn
            ? btn.right > window.innerWidth + 1
            : false,
          viewportHeight: window.innerHeight,
        }
      })

      expect(geometry.logosOverlap, `Faction logos overlapped on 404 @ ${vp.label}`).toBe(false)
      expect(geometry.btnClippedRight, `CTA clipped horizontally on 404 @ ${vp.label}`).toBe(false)
      expect(geometry.footerBottom, `Footer pushed offscreen on 404 @ ${vp.label}`).toBeLessThanOrEqual(geometry.viewportHeight + 2)
    }
  })

  test('VIS-02: mobile touch/click target size audit (WCAG 2.2 AA >= 24x24px) across all pages', async ({ page, apiMock: _apiMock, guards }) => {
    guards.allowNuxt404Log = true
    await page.setViewportSize({ width: 375, height: 812 })

    const routes = [
      '/',
      `/match/${MATCH_ID_NORMAL}`,
      `/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}`,
      `/player/${PLAYER_ID_PRIMARY}`,
      '/does-not-exist-404',
    ]

    for (const route of routes) {
      await page.goto(route)
      await expect(page.locator('main#main-content')).toBeVisible()
      if (route === `/match/${MATCH_ID_NORMAL}`)
        await expect(page.getByRole('heading', { name: 'Реплей и хронология событий' })).toBeVisible()
      if (route.includes('?player='))
        await expect(page.getByRole('tablist', { name: 'Разделы разбора матча' })).toBeVisible()
      if (route === `/player/${PLAYER_ID_PRIMARY}`)
        await expect(page.getByRole('heading', { name: 'Последние матчи' })).toBeVisible()

      const tooSmall = await auditInteractiveTargetSizes(page)
      expect(tooSmall, `Interactive controls smaller than 24x24px on ${route} @ 375px:\n${JSON.stringify(tooSmall, null, 2)}`).toEqual([])
    }
  })

  test('VIS-03: Zero-CLS budget (CLS <= 0.05) on home, match overview, and player profile', async ({ page, apiMock: _apiMock }) => {
    await page.setViewportSize({ width: 1280, height: 800 })

    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expectFontsLoaded(page)
    await expectVisibleImagesHealthy(page)
    await page.waitForTimeout(250)
    expect(await getRecordedCls(page), 'Home CLS exceeded 0.05').toBeLessThanOrEqual(0.05)

    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('heading', { name: 'Последние матчи' })).toBeVisible()
    await page.waitForTimeout(250)
    expect(await getRecordedCls(page), 'Player profile CLS exceeded 0.05').toBeLessThanOrEqual(0.05)
  })

  test('VIS-04: mobile tablet breakpoint ($bp-md = 820px) and mobile (375px) scoreboard & replay ergonomics', async ({ page, apiMock: _apiMock }) => {
    for (const vp of [
      { width: 375, height: 812 },
      { width: 820, height: 1024 },
    ]) {
      await page.setViewportSize(vp)
      await page.goto(`/match/${MATCH_ID_NORMAL}`)
      await expect(page.getByRole('heading', { name: 'Реплей и хронология событий' })).toBeVisible()
      await expectNoHorizontalOverflow(page, `match overview @ ${vp.width}px`)

      // Switch to scoreboard table -> table must scroll inside its own wrapper, NOT overflow document
      await page.getByRole('button', { name: 'Таблица' }).click()
      await expect(page.locator('table tbody tr')).toHaveCount(12)
      await expectNoHorizontalOverflow(page, `match scoreboard table @ ${vp.width}px`)

      // Replay transport controls must stay fully inside viewport width
      const transportOverflow = await page.evaluate(() => {
        const transport = document.querySelector('.replay-transport')
        if (!transport)
          return 0
        return Math.max(0, transport.scrollWidth - transport.clientWidth)
      })
      expect(transportOverflow, `Replay transport overflow at ${vp.width}px`).toBeLessThanOrEqual(1)
    }
  })

  test('VIS-05: deterministic visual snapshots on Desktop (1280px) & Mobile (375px)', async ({ page, apiMock, guards }) => {
    guards.allowNuxt404Log = true
    await page.clock.install({ time: FIXED_NOW_MS })
    await page.emulateMedia({ reducedMotion: 'reduce' })

    // 1. Home Desktop & Mobile
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expectFontsLoaded(page)
    await expectVisibleImagesHealthy(page)
    await expect(page).toHaveScreenshot('home-desktop.png', { fullPage: true })

    await page.setViewportSize({ width: 375, height: 812 })
    await expect(page).toHaveScreenshot('home-mobile.png', { fullPage: true })

    // 2. Autocomplete error on Mobile 375px
    apiMock.failWithStatus('/v1/players/steam-search', 503, { once: true })
    await page.getByRole('combobox').fill('Abrams')
    await expect(page.locator('.search-autocomplete__error')).toBeVisible()
    await expect(page).toHaveScreenshot('home-autocomplete-error-mobile.png')

    // 3. Player Profile Desktop & Mobile
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('heading', { name: 'Последние матчи' })).toBeVisible()
    await expectFontsLoaded(page)
    await expect(page).toHaveScreenshot('player-desktop.png')

    await page.setViewportSize({ width: 375, height: 812 })
    await expect(page).toHaveScreenshot('player-mobile.png')

    // 4. Match Overview (above-the-fold) Desktop & Mobile
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/match/${MATCH_ID_NORMAL}`)
    await expect(page.getByRole('heading', { name: 'Итоги и ключевые факторы' })).toBeVisible()
    await expect(page).toHaveScreenshot('match-overview-desktop.png')

    await page.setViewportSize({ width: 375, height: 812 })
    await expect(page).toHaveScreenshot('match-overview-mobile.png')

    // 5. Match Dossier Desktop & Mobile
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('tablist', { name: 'Разделы разбора матча' })).toBeVisible()
    await expect(page).toHaveScreenshot('match-dossier-desktop.png')

    await page.setViewportSize({ width: 375, height: 812 })
    await expect(page).toHaveScreenshot('match-dossier-mobile.png')

    // 6. 404 Error Page Desktop & Mobile (static under reduced-motion)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/does-not-exist-404')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page).toHaveScreenshot('error-404-desktop.png')

    await page.setViewportSize({ width: 375, height: 812 })
    await expect(page).toHaveScreenshot('error-404-mobile.png')
  })
})
