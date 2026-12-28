export type LockTheme = 'noir' | 'broadsheet'

const THEME_STORAGE_KEY = 'lockplus-theme'

const THEME_META_COLOR: Record<LockTheme, string> = {
  noir: '#0b0a08',
  broadsheet: '#cbbca1',
}

function readInitialTheme(): LockTheme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme
    if (attr === 'broadsheet' || attr === 'noir')
      return attr
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY)
      if (saved === 'broadsheet' || saved === 'noir')
        return saved
    }
    catch {
      // Ignore storage restrictions (private browsing / sandboxed iframes)
    }
  }

  return 'noir'
}

function applyThemeToDocument(theme: LockTheme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta)
      meta.setAttribute('content', THEME_META_COLOR[theme])
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    }
    catch {
      // Ignore storage restrictions
    }
  }
}

export function useTheme() {
  const theme = useState<LockTheme>('lockplus-theme', readInitialTheme)

  function setTheme(next: LockTheme): void {
    if (theme.value === next && typeof document !== 'undefined' && document.documentElement.dataset.theme === next)
      return
    theme.value = next
    applyThemeToDocument(next)
  }

  function toggleTheme(): void {
    setTheme(
      theme.value === 'noir'
        ? 'broadsheet'
        : 'noir',
    )
  }

  return {
    theme: readonly(theme),
    setTheme,
    toggleTheme,
  }
}
