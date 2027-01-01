import {
  expect,
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  expectNoSvgNaN,
  expectVisibleImagesHealthy,
  test,
} from './fixtures/app'
import { MATCH_ID_BRAWL, MATCH_ID_NORMAL, PLAYER_ID_PRIMARY } from './fixtures/deadlock-data'

test.describe('Match overview (/match/[id])', () => {
  test('E2E-07: renders case passport, ranks, 12-player roster, and toggles Команды <-> Таблица', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/match/${MATCH_ID_NORMAL}`)

    await expect(page.getByRole('heading', { level: 1, name: `Матч #${MATCH_ID_NORMAL}` })).toBeVisible()
    await expect(page.getByText('Диапазон рангов')).toBeVisible()
    await expect(page.locator('.match-bar__meta time').first()).toHaveText(/^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/)
    await expect(page.getByRole('heading', { name: 'Состав и оценки матча' })).toBeVisible()
    await expectNoRawI18nKeys(page)

    // 12 players visible in roster
    await expect(page.getByText('AbramsMain').first()).toBeVisible()
    await expect(page.getByText('HazeCarry').first()).toBeVisible()
    await expect(page.getByText('DoormanFeed').first()).toBeVisible()

    await expectVisibleImagesHealthy(page)
    await expectNoHorizontalOverflow(page, 'match overview teams desktop')

    // Switch to Table view
    const tableBtn = page.getByRole('button', { name: 'Таблица' })
    await tableBtn.click()
    await expect(tableBtn).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('table tbody tr')).toHaveCount(12)

    // Switch back to Teams
    const teamsBtn = page.getByRole('button', { name: 'Команды', exact: true })
    await teamsBtn.click()
    await expect(teamsBtn).toHaveAttribute('aria-pressed', 'true')
  })

  test('E2E-08: verdict panel uses ADR-0004 copy (MVP/SVP/Низкий импакт), switches perspective, and jumps to chart', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/match/${MATCH_ID_NORMAL}`)

    const verdictHeading = page.getByRole('heading', { name: 'Итоги и ключевые факторы' })
    await expect(verdictHeading).toBeVisible()

    // ADR-0004: professional terminology, never "Руинер"
    await expect(page.getByText('MVP матча')).toBeVisible()
    await expect(page.getByText('SVP проигравших')).toBeVisible()
    await expect(page.getByText(/Руинер/i)).toHaveCount(0)

    // Default perspective is losing team (Sapphire Flame)
    const causesHeading = page.locator('#verdict-causes-heading')
    await expect(causesHeading).toContainText('Чего не хватило')

    // Switch to winning team (Amber Hand / The Hidden King)
    const verdictSection = page.locator('.verdict-causes')
    const teamButtons = verdictSection.getByRole('button', { pressed: false })
    await teamButtons.first().click()
    await expect(causesHeading).toContainText('За счёт чего победила')

    // Laning summary visible for Normal mode
    await expect(page.getByText('Лайнинг (0-9 мин)')).toBeVisible()

    // Jump-to-chart CTA if present for anchored cause
    const jumpBtn = page.getByRole('button', { name: /Показать на графике/ }).first()
    if (await jumpBtn.count() > 0) {
      await jumpBtn.click()
      await expect(page.getByRole('heading', { name: /Перевес по душам/ })).toBeVisible()
    }
  })

  test('E2E-09: timeline SVG has no NaN coordinates and replay transport, hero filter, and tabs work cleanly', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/match/${MATCH_ID_NORMAL}`)

    const replayHeading = page.getByRole('heading', { name: 'Реплей и хронология событий' })
    await expect(replayHeading).toBeVisible()

    // Wait for replay strip (12 hero tiles)
    const heroTiles = page.locator('.strip-tile')
    await expect(heroTiles).toHaveCount(12)

    await expectNoSvgNaN(page)

    // Toggle hero filter on replay map
    const firstTile = heroTiles.first()
    await firstTile.click()
    await expect(firstTile).toHaveAttribute('aria-pressed', 'true')
    await firstTile.click()
    await expect(firstTile).toHaveAttribute('aria-pressed', 'false')

    // Step forward / backward & play/pause controls
    const clock = page.locator('.replay-transport__clock')
    const initialClock = (await clock.textContent())?.trim()
    await page.getByRole('button', { name: 'Шаг вперед' }).click()
    const steppedClock = (await clock.textContent())?.trim()
    expect(steppedClock).not.toBe(initialClock)

    await page.getByRole('button', { name: 'Шаг назад' }).click()
    await expect(clock).toHaveText(initialClock!)

    // Play -> Pause toggle
    await page.getByRole('button', { name: 'Воспроизвести' }).click()
    await expect(page.getByRole('button', { name: 'Пауза' })).toBeVisible()
    await page.getByRole('button', { name: 'Пауза' }).click()
    await expect(page.getByRole('button', { name: 'Воспроизвести' })).toBeVisible()

    // ADR-0007 regression check: .replay-right-col__inner must not overflow outside its column
    const replayColOverflow = await page.evaluate(() => {
      const col = document.querySelector('.replay-right-col')
      const inner = document.querySelector('.replay-right-col__inner')
      if (!col || !inner)
        return 0
      return Math.max(0, inner.getBoundingClientRect().bottom - col.getBoundingClientRect().bottom)
    })
    expect(replayColOverflow).toBeLessThanOrEqual(2)
  })

  test('E2E-10: Street Brawl mode hides Normal-only sections and omits min_average_badge from ClickHouse requests', async ({ page, apiMock }) => {
    await page.goto(`/match/${MATCH_ID_BRAWL}`)

    await expect(page.getByRole('heading', { level: 1, name: `Матч #${MATCH_ID_BRAWL}` })).toBeVisible()
    await expect(page.getByText('Street Brawl')).toBeVisible()

    // Normal-only sections must be hidden in Street Brawl (ADR-0008)
    await expect(page.getByText('Лайнинг (0-9 мин)')).toHaveCount(0)
    await expect(page.getByText('Walker\'ы')).toHaveCount(0)
    await expect(page.getByText('Flex-слоты')).toHaveCount(0)

    // Navigate into player dossier to verify Street Brawl analytics query params
    await page.goto(`/match/${MATCH_ID_BRAWL}?player=${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('tablist', { name: 'Разделы разбора матча' })).toBeVisible()

    const brawlAnalyticsRequests = apiMock.requests.filter(
      r => r.pathname.startsWith('/v1/analytics/') && r.searchParams.get('game_mode') === 'street_brawl',
    )
    expect(brawlAnalyticsRequests.length).toBeGreaterThan(0)
    for (const req of brawlAnalyticsRequests) {
      expect(req.searchParams.has('min_average_badge'), `Street Brawl request must omit min_average_badge: ${req.url}`).toBe(false)
    }
  })
})
