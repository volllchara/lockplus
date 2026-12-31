import {
  expect,
  expectFontsLoaded,
  expectNoHorizontalOverflow,
  expectVisibleImagesHealthy,
  test,
} from './fixtures/app'
import { MATCH_ID_NORMAL, PLAYER_ID_PRIMARY } from './fixtures/deadlock-data'

test.describe('Home page, unified search, autocomplete, and recents', () => {
  test('E2E-01: renders home stage, hero gallery, fonts, and zero overflow on desktop & mobile', async ({ page, apiMock: _apiMock }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Разбор матчей и игроков Deadlock' })).toBeVisible()
    await expect(page.getByRole('combobox')).toBeVisible()
    await expect(page.locator('.hero-strip')).toHaveCount(4)
    await expect(page.getByRole('navigation', { name: 'Основная навигация' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'deadlock-api.com' })).toBeVisible()

    await expectFontsLoaded(page)
    await expectVisibleImagesHealthy(page)
    await expectNoHorizontalOverflow(page, 'home desktop 1280px')

    await page.setViewportSize({ width: 375, height: 812 })
    await expectNoHorizontalOverflow(page, 'home mobile 375px')
  })

  test('E2E-02: validates empty/short queries and routes directly by Match ID, SteamID64, and Steam URL', async ({ page, apiMock: _apiMock }) => {
    await page.goto('/')
    const input = page.getByRole('combobox')
    const submitBtn = page.getByRole('button', { name: 'Найти' })

    // Empty submit
    await submitBtn.click()
    await expect(input).toHaveAttribute('aria-invalid', 'true')
    await expect(page.locator('.match-search-form__error')).toContainText('Введите ID матча')

    // Too short (1 char)
    await input.fill('a')
    await submitBtn.click()
    await expect(page.locator('.match-search-form__error')).toContainText('минимум 2 символа')

    // Valid Match ID -> /match/[id]
    await input.fill(String(MATCH_ID_NORMAL))
    await submitBtn.click()
    await expect(page).toHaveURL(new RegExp(`/match/${MATCH_ID_NORMAL}$`))

    // SteamID64 -> /player/[accountId]
    await page.goto('/')
    await input.fill('76561198000000001')
    await submitBtn.click()
    await expect(page).toHaveURL(/\/player\/39734273$/)

    // Steam profile URL -> /player/[accountId]
    await page.goto('/')
    await input.fill('https://steamcommunity.com/profiles/76561198000000001')
    await submitBtn.click()
    await expect(page).toHaveURL(/\/player\/39734273$/)
  })

  test('E2E-03: unified autocomplete shows match action + players with full keyboard navigation & clear button', async ({ page, apiMock: _apiMock }) => {
    await page.goto('/')
    const input = page.getByRole('combobox')

    await input.fill(String(MATCH_ID_NORMAL))
    const listbox = page.getByRole('listbox', { name: 'Результаты быстрого поиска' })
    await expect(listbox).toBeVisible()
    await expect(input).toHaveAttribute('aria-expanded', 'true')

    const matchOpt = listbox.getByRole('option', {
      name: new RegExp(`Открыть матч #${MATCH_ID_NORMAL}`),
    })
    await expect(matchOpt).toBeVisible()

    // ArrowDown highlights first option
    await input.press('ArrowDown')
    await expect(matchOpt).toHaveAttribute('aria-selected', 'true')
    const activeId = await input.getAttribute('aria-activedescendant')
    expect(activeId).toBeTruthy()

    // Escape closes dropdown
    await input.press('Escape')
    await expect(listbox).toBeHidden()
    await expect(input).toHaveAttribute('aria-expanded', 'false')

    // Clear button clears input and restores focus
    const clearBtn = page.getByRole('button', { name: 'Очистить поле поиска' })
    await clearBtn.click()
    await expect(input).toHaveValue('')
    await expect(input).toBeFocused()

    // Player autocomplete + keyboard Enter selection
    await input.fill('Abrams')
    const playerOpt = listbox.getByRole('option', { name: /AbramsMain/ })
    await expect(playerOpt).toBeVisible()
    await input.press('ArrowDown')
    await expect(playerOpt).toHaveAttribute('aria-selected', 'true')
    await input.press('Enter')
    await expect(page).toHaveURL(new RegExp(`/player/${PLAYER_ID_PRIMARY}$`))
  })

  test('E2E-04: autocomplete displays API error with Retry button and recovers cleanly on desktop and 320px mobile', async ({ page, apiMock }) => {
    apiMock.failWithStatus('/v1/players/steam-search', 503, { once: true })

    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/')

    const input = page.getByRole('combobox')
    await input.fill('Abrams')

    const errorBox = page.locator('.search-autocomplete__error')
    await expect(errorBox).toBeVisible()
    await expect(errorBox).toContainText('503')

    // Mobile regression guard: error banner + Retry button must never overflow 320px viewport
    await expectNoHorizontalOverflow(page, 'autocomplete error at 320px')

    const retryBtn = errorBox.getByRole('button', { name: 'Повторить' })
    await expect(retryBtn).toBeVisible()
    await retryBtn.click()

    const listbox = page.getByRole('listbox', { name: 'Результаты быстрого поиска' })
    await expect(listbox.getByRole('option', { name: /AbramsMain/ })).toBeVisible()
    await expect(errorBox).toBeHidden()
  })

  test('E2E-05: player search results panel syncs with /?q=, handles empty & error retry, and restores hero gallery on close', async ({ page, apiMock }) => {
    await page.goto('/')
    const input = page.getByRole('combobox')
    const submitBtn = page.getByRole('button', { name: 'Найти' })

    await input.fill('AbramsMain')
    await submitBtn.click()

    await expect(page).toHaveURL(/\/\?q=AbramsMain/)
    await expect(page.getByRole('heading', { name: /Результаты: «AbramsMain»/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /AbramsMain/ })).toBeVisible()

    // Reload restores search state from URL
    await page.reload()
    await expect(page.getByRole('link', { name: /AbramsMain/ })).toBeVisible()

    // Close restores hero gallery and removes ?q
    await page.getByRole('button', { name: 'Скрыть' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('.hero-strip')).toHaveCount(4)

    // Empty results state
    await input.fill('NonExistentNickXYZ')
    await submitBtn.click()
    await expect(page.getByText(/Игроки с таким ником или ID не найдены/)).toBeVisible()

    // Error state + Retry
    apiMock.failWithStatus('/v1/players/steam-search', 503, { once: true })
    await input.fill('BebopHook')
    await submitBtn.click()
    await expect(page.locator('.player-search-results__feedback[role="alert"]')).toContainText('503')
    await page.locator('.player-search-results').getByRole('button', { name: 'Повторить' }).click()
    await expect(page.getByRole('link', { name: /BebopHook/ })).toBeVisible()
  })

  test('E2E-06: records recent player and match in cookies and supports removing recent player', async ({ page, apiMock: _apiMock }) => {
    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('heading', { level: 1, name: /AbramsMain/ })).toBeVisible()

    await page.goto(`/match/${MATCH_ID_NORMAL}`)
    await expect(page.getByRole('heading', { name: 'Состав и оценки матча' })).toBeVisible()

    await page.goto('/')
    const playersNav = page.getByRole('navigation', { name: 'Недавние игроки' })
    const matchesNav = page.getByRole('navigation', { name: 'Недавние матчи' })

    await expect(playersNav.getByRole('link', { name: /AbramsMain/ })).toBeVisible()
    await expect(matchesNav.getByRole('link', {
      name: String(MATCH_ID_NORMAL),
    })).toBeVisible()

    await playersNav.getByRole('button', { name: 'Убрать AbramsMain из недавних' }).click()
    await expect(playersNav).toHaveCount(0)
    await expect(matchesNav).toBeVisible()
  })
})
