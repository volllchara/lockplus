import {
  expect,
  expectNoHorizontalOverflow,
  test,
} from './fixtures/app'
import { MATCH_ID_NORMAL, PLAYER_ID_PRIMARY } from './fixtures/deadlock-data'

test.describe('Error pages, API error classification, and resilience', () => {
  test('E2E-17: renders fullbleed 404 ErrorRiftStage, hides Retry for 404, recovers to /, and handles reduced-motion', async ({ page, apiMock: _apiMock, guards }) => {
    guards.allowNuxt404Log = true
    await page.goto('/does-not-exist-404')

    await expect(page).toHaveTitle(/404 - Страница не найдена - LOCK\+/)
    const h1 = page.getByRole('heading', { level: 1 })
    await expect(h1).toContainText('Ошибка 404:')
    await expect(h1).toContainText('Страница не найдена')

    // Retry button must not appear on 404
    await expect(page.getByRole('button', { name: 'Повторить' })).toHaveCount(0)

    // Canvas is mounted with non-zero dimensions
    const canvasBox = await page.locator('canvas.patron-rift__canvas').boundingBox()
    expect(canvasBox).not.toBeNull()
    expect(canvasBox!.width).toBeGreaterThan(200)
    expect(canvasBox!.height).toBeGreaterThan(200)

    await expectNoHorizontalOverflow(page, '404 error page desktop')

    // Go home clears error state cleanly
    await page.getByRole('button', { name: 'На главную' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Разбор матчей и игроков Deadlock' })).toBeVisible()

    // Reduced-motion mode on 404 must render cleanly without errors
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/another-missing-page')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Страница не найдена')
    await page.mouse.move(120, 200)
    await page.mouse.move(900, 300)
  })

  test('E2E-18: hides Retry button on non-retryable 400 invalid IDs for match and player routes', async ({ page, apiMock: _apiMock }) => {
    // Invalid Match ID
    await page.goto('/match/not-a-valid-id')
    const matchAlert = page.locator('.ui-state--error[role="alert"]')
    await expect(matchAlert).toBeVisible()
    await expect(matchAlert).toContainText('Не удалось загрузить матч')
    await expect(matchAlert.getByRole('button', { name: 'Повторить' })).toHaveCount(0)
    await expect(matchAlert.getByRole('link', { name: 'Вернуться к поиску' })).toBeVisible()

    // Invalid Player ID -> fullbleed 404 page
    await page.goto('/player/450741116%D0%B2%D1%8B%D1%84')
    await expect(page).toHaveTitle(/404 - Страница не найдена - LOCK\+/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Ошибка 404:')
    await expect(page.getByRole('button', { name: 'Повторить' })).toHaveCount(0)
    await page.getByRole('button', { name: 'На главную' }).click()
    await expect(page).toHaveURL(/\/$/)
  })

  test('E2E-19: classifies 404, 429 (with Retry-After), 503, and network abort with working Retry recovery', async ({ page, apiMock }) => {
    // 1. Match 404
    await page.goto('/match/999999999')
    const alert = page.locator('.ui-state--error[role="alert"]')
    await expect(alert).toContainText('не найден')
    await expect(alert.getByRole('button', { name: 'Повторить' })).toBeVisible()

    // 1b. Player 404 -> fullbleed 404 ErrorRiftStage page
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
