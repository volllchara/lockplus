import { describe, expect, it } from 'vitest'
import {
  extractDirectAccountId,
  isValidMatchId,
  parsePlayerSearchQuery,
  sanitizeHttpsImageUrl,
  sanitizeSteamProfileUrl,
  steamId64ToAccountId,
} from '../../shared/utils/search-query'

describe('search-query helpers', () => {
  it('validates Match IDs strictly as 5..14 digits', () => {
    expect(isValidMatchId('157785345')).toBe(true)
    expect(isValidMatchId(' 12345 ')).toBe(true)
    expect(isValidMatchId('1234')).toBe(false)
    expect(isValidMatchId('76561198012345678')).toBe(false)
    expect(isValidMatchId('abc12345')).toBe(false)
  })

  it('converts SteamID64 to SteamID3 account ID using BigInt', () => {
    expect(steamId64ToAccountId('76561197960265729')).toBe(1)
    expect(steamId64ToAccountId('76561198012345678')).toBe(52079950)
    expect(steamId64ToAccountId('76561197960265728')).toBeNull()
    expect(steamId64ToAccountId('123456')).toBeNull()
  })

  it('extracts direct account IDs from SteamID64, Steam profile URLs, and SteamID3 brackets', () => {
    expect(extractDirectAccountId('https://steamcommunity.com/profiles/76561198012345678/')).toBe(52079950)
    expect(extractDirectAccountId('steamcommunity.com/profiles/76561198012345678')).toBe(52079950)
    expect(extractDirectAccountId('[U:1:52079950]')).toBe(52079950)
    expect(extractDirectAccountId('U:1:52079950')).toBe(52079950)
    expect(extractDirectAccountId('Shroud')).toBeNull()
  })

  it('parses player search queries into empty, direct_account, numeric_candidate, or text', () => {
    expect(parsePlayerSearchQuery('   ')).toEqual({ kind: 'empty' })
    expect(parsePlayerSearchQuery('76561198012345678')).toEqual({
      kind: 'direct_account',
      accountId: 52079950,
      raw: '76561198012345678',
    })
    expect(parsePlayerSearchQuery('52079950')).toEqual({
      kind: 'numeric_candidate',
      accountId: 52079950,
      raw: '52079950',
    })
    expect(parsePlayerSearchQuery('Samosval')).toEqual({
      kind: 'text',
      query: 'Samosval',
    })
  })

  it('sanitizes external Steam profile URLs and HTTPS avatar URLs', () => {
    expect(sanitizeSteamProfileUrl('https://steamcommunity.com/profiles/76561198012345678/'))
      .toBe('https://steamcommunity.com/profiles/76561198012345678/')
    expect(sanitizeSteamProfileUrl('https://steamcommunity.com/id/shroud/'))
      .toBe('https://steamcommunity.com/id/shroud/')
    expect(sanitizeSteamProfileUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeSteamProfileUrl('https://evil.example/profiles/123')).toBeNull()

    expect(sanitizeHttpsImageUrl('https://avatars.steamstatic.com/abc_medium.jpg'))
      .toBe('https://avatars.steamstatic.com/abc_medium.jpg')
    expect(sanitizeHttpsImageUrl('http://avatars.steamstatic.com/abc.jpg')).toBeNull()
    expect(sanitizeHttpsImageUrl('javascript:alert(1)')).toBeNull()
  })
})
