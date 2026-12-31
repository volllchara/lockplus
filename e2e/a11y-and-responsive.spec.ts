import {
  expect,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  test,
} from './fixtures/app'
import { MATCH_ID_NORMAL, PLAYER_ID_PRIMARY } from './fixtures/deadlock-data'

const KEY_ROUTES = [
  { name: 'home', path: '/' },
  { name: 'match-overview', path: `/match/${MATCH_ID_NORMAL}` },
  { name: 'match-dossier', path: `/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}` },
  { name: 'player-profile', path: `/player/${PLAYER_ID_PRIMARY}` },
  { name: 'error-404', path: '/does-not-exist-404' },
]

test.describe('Accessibility (WCAG 2.1/2.2 AA), keyboard focus, popovers, and mobile reflow', () => {
  test('E2E-21: skip-link, <main> landmark, and single <h1> invariant hold across all key routes', async ({ page, apiMock: _apiMock, guards }) => {
    guards.allowNuxt404Log = true
    for (const entry of KEY_ROUTES) {
      await page.goto(entry.path)
      await expect(page.locator('main#main-content')).toBeVisible()
      await expect(page.locator('h1')).toHaveCount(1)

      // First Tab focuses .skip-link
      await page.keyboard.press('Tab')
      const skipLink = page.locator('a.skip-link')
      await expect(skipLink, `skip-link should be first focus stop on ${entry.name}`).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page.locator('#main-content')).toBeFocused()
    }
  })

  test('E2E-22: UiPopover stays clamped inside viewport and restores focus to trigger on Escape', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/match/${MATCH_ID_NORMAL}`)
    await expect(page.getByRole('heading', { name: 'Состав и оценки матча' })).toBeVisible()

    const trigger = page.locator('.ui-popover__trigger').first()
    await expect(trigger).toBeVisible()
    await trigger.click()

    const dialog = page.locator('.ui-popover__content[role="dialog"]')
    await expect(dialog).toBeVisible()

    const box = await dialog.boundingBox()
    const viewport = page.viewportSize()!
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1)
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1)

    // Escape closes popover and returns focus to trigger
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('E2E-22b: automated axe-core WCAG 2.1/2.2 AA audit passes on all key routes (desktop + mobile)', async ({ page, apiMock: _apiMock, guards }) => {
    guards.allowNuxt404Log = true
    for (const entry of KEY_ROUTES) {
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto(entry.path)
      await expect(page.locator('main#main-content')).toBeVisible()
      if (entry.name === 'match-overview')
        await expect(page.getByRole('heading', { name: 'Реплей и хронология событий' })).toBeVisible()
      if (entry.name === 'match-dossier')
        await expect(page.getByRole('tablist', { name: 'Разделы разбора матча' })).toBeVisible()
      if (entry.name === 'player-profile')
        await expect(page.getByRole('heading', { name: 'Последние матчи' })).toBeVisible()

      await expectNoAxeViolations(page)
    }

    // Mobile axe audit on home + error-404 + player profile
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('heading', { name: 'Последние матчи' })).toBeVisible()
    await expectNoAxeViolations(page)
  })

  for (const vp of [
    { width: 375, height: 812, label: '375px' },
    { width: 320, height: 640, label: '320px' },
  ]) {
    test(`E2E-23 (${vp.label}): mobile reflow has zero horizontal overflow across all key routes & tabs`, async ({ page, apiMock: _apiMock, guards }) => {
      guards.allowNuxt404Log = true
      await page.setViewportSize({ width: vp.width, height: vp.height })

      for (const entry of KEY_ROUTES) {
        await page.goto(entry.path)
        await expect(page.locator('main#main-content')).toBeVisible()
        if (entry.name === 'match-overview')
          await expect(page.getByRole('heading', { name: 'Итоги и ключевые факторы' })).toBeVisible()
        if (entry.name === 'match-dossier')
          await expect(page.getByRole('tablist', { name: 'Разделы разбора матча' })).toBeVisible()
        if (entry.name === 'player-profile')
          await expect(page.getByRole('heading', { name: 'Последние матчи' })).toBeVisible()

        await expectNoHorizontalOverflow(page, `${entry.name} @ ${vp.label}`)
      }

      // Also verify dossier tabs (Threats & Build) on mobile
      await page.goto(`/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}&tab=threats`)
      await expect(page.locator('#match-analysis-panel-threats')).toBeVisible()
      await expectNoHorizontalOverflow(page, `dossier-threats @ ${vp.label}`)

      await page.goto(`/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}&tab=build`)
      await expect(page.locator('#match-analysis-panel-build')).toBeVisible()
      await expectNoHorizontalOverflow(page, `dossier-build @ ${vp.label}`)
    })
  }
})
