import {
  expect,
  expectNoHorizontalOverflow,
  test,
} from './fixtures/app'
import { MATCH_ID_NORMAL, PLAYER_ID_PRIMARY } from './fixtures/deadlock-data'

test.describe('Error pages, API error classification, and resilience', () => {
  test('E2E-17: renders consistent 404 ErrorStage inside default layout, hides Retry for 404, recovers to /, and handles reduced-motion', async ({ page, apiMock: _apiMock, guards }) => {
    guards.allowNuxt404Log = true
    await page.goto('/does-not-exist-404')

    await expect(page).toHaveTitle(/404 - Страница не найдена - LOCK\+/)
    const h1 = page.getByRole('heading', { level: 1 })
    await expect(h1).toContainText('Ошибка 404:')
    await expect(h1).toContainText('Страница не найдена')

    // Default layout chrome (header + footer) and error dossier card are present
    await expect(page.locator('header.site-header')).toBeVisible()
    await expect(page.locator('footer.site-footer')).toBeVisible()
    await expect(page.locator('.error-card')).toBeVisible()

    // Retry button must not appear on 404
    await expect(page.getByRole('button', { name: 'Повторить' })).toHaveCount(0)

    await expectNoHorizontalOverflow(page, '404 error page desktop')

    // Go home clears error state cleanly
    await page.getByRole('button', { name: 'На главную' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Разбор матчей и игроков Deadlock' })).toBeVisible()

    // Reduced-motion mode on 404 must render cleanly without errors
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/another-missing-page')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Страница не найдена')
    await expect(page.locator('.error-card')).toBeVisible()
  })

  test('E2E-18: routes non-retryable 400 invalid IDs for both match and player to the 404 error page', async ({ page, apiMock: _apiMock }) => {
    // Invalid Match ID -> 404 page
    await page.goto('/match/not-a-valid-id')
    await expect(page).toHaveTitle(/404 - Страница не найдена - LOCK\+/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Ошибка 404:')
    await expect(page.getByRole('button', { name: 'Повторить' })).toHaveCount(0)
    await page.getByRole('button', { name: 'На главную' }).click()
    await expect(page).toHaveURL(/\/$/)

    // Invalid Player ID -> 404 page
    await page.goto('/player/450741116%D0%B2%D1%8B%D1%84')
    await expect(page).toHaveTitle(/404 - Страница не найдена - LOCK\+/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Ошибка 404:')
    await expect(page.getByRole('button', { name: 'Повторить' })).toHaveCount(0)
    await page.getByRole('button', { name: 'На главную' }).click()
    await expect(page).toHaveURL(/\/$/)
  })

  test('E2E-19: classifies 404, 429 (with Retry-After), 503, and network abort with working Retry recovery', async ({ page, apiMock }) => {
    const alert = page.locator('.ui-state--error[role="alert"]')

    // 1. Match 404 -> 404 error page
    await page.goto('/match/999999999')
    await expect(page).toHaveTitle(/404 - Страница не найдена - LOCK\+/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Ошибка 404:')
    await expect(page.getByRole('button', { name: 'Повторить' })).toHaveCount(0)
    await page.getByRole('button', { name: 'На главную' }).click()
    await expect(page).toHaveURL(/\/$/)

    // 1b. Player 404 -> 404 error page
    apiMock.failWithStatus('/v1/players/steam', 404, { once: true })
    apiMock.failWithStatus('/v1/players/999999999/match-history', 404, { once: true })
    apiMock.failWithStatus('/v1/players/999999999/rank', 404, { once: true })
    apiMock.failWithStatus('/v1/players/hero-stats', 404, { once: true })
    await page.goto('/player/999999999')
    await expect(page).toHaveTitle(/404 - Страница не найдена - LOCK\+/)
    const notFoundH1 = page.getByRole('heading', { level: 1 })
    await expect(notFoundH1).toContainText('Ошибка 404:')
    await expect(page.getByRole('button', { name: 'Повторить' })).toHaveCount(0)
    await page.getByRole('button', { name: 'На главную' }).click()
    await expect(page).toHaveURL(/\/$/)

    // 2. Match 429 with Retry-After -> Retry succeeds
    apiMock.failWithStatus(`/v1/matches/${MATCH_ID_NORMAL}/metadata`, 429, { once: true, retryAfter: '3' })
    await page.goto(`/match/${MATCH_ID_NORMAL}`)
    await expect(alert).toContainText('429')
    await expect(alert).toContainText('~3 с')
    await alert.getByRole('button', { name: 'Повторить' }).click()
    await expect(page.getByRole('heading', { name: 'Состав и оценки матча' })).toBeVisible()

    // 3. Player 503 on both steam + match-history + rank -> Retry succeeds
    apiMock.failWithStatus('/v1/players/steam', 503, { once: true })
    apiMock.failWithStatus(`/v1/players/${PLAYER_ID_PRIMARY}/match-history`, 503, { once: true })
    apiMock.failWithStatus(`/v1/players/${PLAYER_ID_PRIMARY}/rank`, 503, { once: true })
    apiMock.failWithStatus('/v1/players/hero-stats', 503, { once: true })
    await page.goto(`/player/${PLAYER_ID_PRIMARY}`)
    await expect(alert).toContainText('503')
    await alert.getByRole('button', { name: 'Повторить' }).click()
    await expect(page.getByRole('heading', { level: 1, name: /AbramsMain/ })).toBeVisible()

    // 4. Network failure on fresh match load -> Retry succeeds
    apiMock.abortWithNetworkError(`/v1/matches/${MATCH_ID_NORMAL}/metadata`, true)
    await page.goto(`/match/${MATCH_ID_NORMAL}`)
    await expect(alert).toContainText('api.deadlock-api.com')
    await alert.getByRole('button', { name: 'Повторить' }).click()
    await expect(page.getByRole('heading', { name: 'Состав и оценки матча' })).toBeVisible()
  })

  test('E2E-20: degrades gracefully when all ClickHouse analytics endpoints return 503', async ({ page, apiMock }) => {
    apiMock.failWithStatus('/v1/analytics/', 503)

    // Overview falls back to local z-scores
    await page.goto(`/match/${MATCH_ID_NORMAL}`)
    await expect(page.getByRole('heading', { name: 'Состав и оценки матча' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Итоги и ключевые факторы' })).toBeVisible()

    // Dossier falls back to popularItems without crashing
    await page.goto(`/match/${MATCH_ID_NORMAL}?player=${PLAYER_ID_PRIMARY}`)
    await expect(page.getByRole('tablist', { name: 'Разделы разбора матча' })).toBeVisible()
    await page.getByRole('tab', { name: /Билд и закупка/ }).click()
    await expect(page.locator('#match-analysis-panel-build')).toBeVisible()
  })
})
