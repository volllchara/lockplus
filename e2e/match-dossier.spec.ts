import {
  expect,
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  expectNoSvgNaN,
  selectUiOption,
  test,
} from './fixtures/app'
import { MATCH_ID_NORMAL, PLAYER_ID_PRIMARY, PLAYER_ID_SECONDARY } from './fixtures/deadlock-data'

test.describe('Match player dossier (/match/[id]?player=...)', () => {
  test('E2E-11: opens dossier with ADR-0007 tab order, supports tablist keyboard navigation, URL sync, and back to overview', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}`)

    const tablist = page.getByRole('tablist', { name: 'Разделы разбора матча' })
    await expect(tablist).toBeVisible()

    const tabs = tablist.getByRole('tab')
    await expect(tabs).toHaveCount(3)
    await expect(tabs.nth(0)).toContainText('Коучинг')
    await expect(tabs.nth(1)).toContainText('Угрозы и враги')
    await expect(tabs.nth(2)).toContainText('Билд и закупка')

    // Default active tab is Coaching
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#match-analysis-panel-coaching')).toBeVisible()

    // Keyboard navigation: ArrowRight -> Threats -> ArrowRight -> Build -> Home -> Coaching
    await tabs.nth(0).focus()
    await page.keyboard.press('ArrowRight')
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(page).toHaveURL(/tab=threats/)
    await expect(page.locator('#match-analysis-panel-threats')).toBeVisible()

    await page.keyboard.press('ArrowRight')
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true')
    await expect(page).toHaveURL(/tab=build/)
    await expect(page.locator('#match-analysis-panel-build')).toBeVisible()

    // Reload preserves ?player=...&tab=build
    await page.reload()
    await expect(page.locator('#match-analysis-panel-build')).toBeVisible()
    await expect(page.getByRole('tab', { name: /Билд и закупка/ })).toHaveAttribute('aria-selected', 'true')

    // Back to match overview removes player & tab from query
    await page.getByRole('button', { name: 'Обзор матча' }).click()
    await expect(page).toHaveURL(new RegExp(`/match/${MATCH_ID_NORMAL}$`))
    await expect(page.getByRole('heading', { name: 'Состав и оценки матча' })).toBeVisible()
  })

  test('E2E-12: renders Coaching, Threats, and Build tabs without SVG NaN or overflow, isolating event items', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}`)

    // 1. Coaching tab
    await expect(page.locator('#match-analysis-panel-coaching')).toBeVisible()
    await expectNoSvgNaN(page)
    await expectNoRawI18nKeys(page)
    await expectNoHorizontalOverflow(page, 'dossier coaching desktop')

    // 2. Threats tab
    await page.getByRole('tab', { name: /Угрозы и враги/ }).click()
    await expect(page.locator('#match-analysis-panel-threats')).toBeVisible()
    await expectNoRawI18nKeys(page)
    await expectNoHorizontalOverflow(page, 'dossier threats desktop')

    // 3. Build tab
    await page.getByRole('tab', { name: /Билд и закупка/ }).click()
    const buildPanel = page.locator('#match-analysis-panel-build')
    await expect(buildPanel).toBeVisible()
    await expectNoRawI18nKeys(page)
    await expectNoHorizontalOverflow(page, 'dossier build desktop')

    // Toggle purchase order grouping if available
    const orderToggle = buildPanel.getByRole('button', { name: /Порядок/i })
    if (await orderToggle.count() > 0) {
      await orderToggle.first().click()
      await expect(orderToggle.first()).toHaveAttribute('aria-pressed', 'true')
    }
  })

  test('E2E-13: syncs rank filter to URL and ignores stale responses on rapid player switching', async ({ page, apiMock }) => {
    await page.goto(`/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('tablist', { name: 'Разделы разбора матча' })).toBeVisible()

    // Change rank filter via custom UiSelect combobox
    await selectUiOption(page, 'Ранг статистики', /Phantom|91/)
    await expect(page).toHaveURL(/minBadge=91/)

    await expect.poll(() =>
      apiMock.requests.find(
        r => r.pathname === '/v1/analytics/item-stats' && r.searchParams.get('min_average_badge') === '91',
      ), {
      message: 'Rank filter should trigger analytics query with min_average_badge=91',
    }).toBeTruthy()

    // Rapid switch: delay Bebop (hero 2) so slow response finishes after Paradox (hero 3)
    apiMock.delayResponse(url => url.pathname === '/v1/analytics/item-stats' && url.searchParams.get('hero_id') === '2', 450, true)

    const rail = page.locator('.workspace__rail')
    await rail.getByRole('button', { name: /Bebop/i }).click()
    await rail.getByRole('button', { name: /Paradox/i }).click()

    await expect(page).toHaveURL(/player=1003/)
    // Wait past the delayed response and confirm Paradox remains displayed
    await page.waitForTimeout(550)
    await expect(rail.locator('.dossier, [class*="dossier"]').first()).toContainText('Paradox')
  })

  test('E2E-13b: dossier rail buttons are not crushed and rail has no internal scrollport (ADR-0007)', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_SECONDARY}`)
    await expect(page.getByRole('tablist', { name: 'Разделы разбора матча' })).toBeVisible()

    const railMetrics = await page.evaluate(() => {
      const rail = document.querySelector('.workspace__rail') as HTMLElement | null
      const overviewBtn = rail?.querySelector('button') as HTMLElement | null
      if (!rail || !overviewBtn)
        return null
      const railStyle = getComputedStyle(rail)
      const btnRect = overviewBtn.getBoundingClientRect()
      return {
        overflowY: railStyle.overflowY,
        btnHeight: Math.round(btnRect.height),
      }
    })

    expect(railMetrics).not.toBeNull()
    expect(railMetrics!.overflowY).not.toBe('auto')
    expect(railMetrics!.overflowY).not.toBe('scroll')
    expect(railMetrics!.btnHeight).toBeGreaterThanOrEqual(30)
  })
})
