import {
  expect,
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  expectVisibleImagesHealthy,
  selectUiOption,
  test,
} from './fixtures/app'
import {
  MATCH_ID_NORMAL,
  PLAYER_ID_PRIMARY,
  PLAYER_ID_SECONDARY,
  PLAYER_ID_UNRANKED,
} from './fixtures/deadlock-data'

test.describe('Player profile (/player/[id])', () => {
  test('E2E-14: renders profile card, rank seal, 20-game performance, teammates, and links to teammate & match', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)

    await expect(page.getByRole('heading', { level: 1, name: /AbramsMain/ })).toBeVisible()
    await expect(page.getByText('Archon III')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Последние матчи' })).toBeVisible()
    await expect(page.locator('.player-match-row__sub time').first()).toHaveText(/^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/)
    await expect(page.getByRole('link', { name: /BebopHook/ })).toBeVisible()
    await expectNoRawI18nKeys(page)

    await expectVisibleImagesHealthy(page)
    await expectNoHorizontalOverflow(page, 'player profile desktop')

    // Click teammate link -> navigates to teammate profile
    await page.getByRole('link', { name: /BebopHook/ }).click()
    await expect(page).toHaveURL(new RegExp(`/player/${PLAYER_ID_SECONDARY}$`))
    await expect(page.getByRole('heading', { level: 1, name: /BebopHook/ })).toBeVisible()

    // Go back and click first match -> opens match overview /match/[id]
    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)
    const firstMatchLink = page.locator('.player-match-row').first()
    await expect(firstMatchLink).toBeVisible()
    await firstMatchLink.click()
    await expect(page).toHaveURL(new RegExp(`/match/${MATCH_ID_NORMAL}$`))
    await expect(page.getByRole('heading', { name: 'Состав и оценки матча' })).toBeVisible()
  })

  test('E2E-15: syncs mode/hero filters, top-hero toggle, and pagination (35 matches -> 3 pages) with URL', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)

    const pagination = page.getByRole('navigation', { name: 'Страницы истории матчей' })
    await expect(pagination).toBeVisible()
    await expect(pagination).toContainText('Показано 1-15 из 35')
    await expect(page.locator('.player-match-row')).toHaveCount(15)

    // Next page -> ?page=2
    await pagination.getByRole('button', { name: 'Следующая страница' }).click()
    await expect(page).toHaveURL(/page=2/)
    await expect(pagination).toContainText('Показано 16-30 из 35')

    // Reload preserves ?page=2
    await page.reload()
    await expect(page.getByRole('navigation', { name: 'Страницы истории матчей' })).toContainText('Показано 16-30 из 35')

    // Mode filter resets page to 1 and syncs ?mode=ranked
    await page.getByRole('button', { name: 'Ranked' }).click()
    await expect(page).toHaveURL(/mode=ranked/)
    await expect(page).not.toHaveURL(/page=/)

    // Hero select filter syncs ?hero=
    await selectUiOption(page, 'Герой', /Abrams/)
    await expect(page).toHaveURL(/hero=1/)
    await expect(page.locator('.player-match-row').first()).toContainText('Abrams')

    // Reset via mode=all and hero=''
    await page.getByRole('button', { name: 'Все' }).click()
    await selectUiOption(page, 'Герой', /Все герои/)
    await expect(page).not.toHaveURL(/mode=/)
    await expect(page).not.toHaveURL(/hero=/)
  })

  test('E2E-16: handles unranked empty player and partial API failure banner gracefully', async ({ page, apiMock }) => {
    // 1. Unranked + empty history
    await page.goto(`/player/${PLAYER_ID_UNRANKED}`)
    await expect(page.getByRole('heading', { level: 1, name: /NewPlayerUnranked/ })).toBeVisible()
    await expect(page.getByText('История матчей пуста')).toBeVisible()

    // 2. Partial failure on mate-stats -> profile still renders + info banner
    apiMock.failWithStatus(`/v1/players/${PLAYER_ID_PRIMARY}/mate-stats`, 503)
    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('heading', { level: 1, name: /AbramsMain/ })).toBeVisible()
    await expect(page.getByText('Часть данных временно недоступна')).toBeVisible()
    await expect(page.locator('.player-match-row').first()).toBeVisible()
  })
})
