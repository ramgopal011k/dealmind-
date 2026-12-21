import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'

export const THEMES = [
  {
    id: 'paper',
    name: 'Paper',
    description: 'Cool paper canvas, crisp white sheets, yellow marker quotes',
    mode: 'light',
    metaColor: '#f6f7f8',
    swatches: ['#f6f7f8', '#ffffff', '#14171c', '#fde047'],
    chart: {
      ink2: '#363c46',
      ink3: '#575f6d',
      raised: '#eceff2',
      line: '#dfe3e8',
      grid: 'rgba(20, 23, 28, 0.08)',
      c1: '#1f4b7a',
      c2: '#15803d',
      c3: '#b45309',
      c4: '#3b6ea5',
      c5: '#b91c1c',
      c6: '#575f6d',
    },
  },
  {
    id: 'ink',
    name: 'Ink',
    description: 'Low-glare charcoal surface with high-contrast muted text',
    mode: 'dark',
    metaColor: '#111317',
    swatches: ['#111317', '#1b1f26', '#7aa2d6', '#fde047'],
    chart: {
      ink2: '#cdd2da',
      ink3: '#9ba3b0',
      raised: '#232831',
      line: '#2c323d',
      grid: 'rgba(255, 255, 255, 0.08)',
      c1: '#7aa2d6',
      c2: '#4ade80',
      c3: '#fbbf24',
      c4: '#93c5fd',
      c5: '#f87171',
      c6: '#9ba3b0',
    },
  },
]

const STORAGE_KEY = 'dealmind.theme'
const LEGACY_MAP = {
  paper: 'paper',
  daylight: 'paper',
  ink: 'ink',
  obsidian: 'ink',
  midnight: 'ink',
  graphite: 'ink',
}
const VALID_IDS = new Set(THEMES.map((t) => t.id))

function readStoredTheme() {
  try {
    const val = localStorage.getItem(STORAGE_KEY)
    return val && LEGACY_MAP[val] ? LEGACY_MAP[val] : 'paper'
  } catch {
    return 'paper'
  }
}

const ThemeContext = createContext(null)

export function ThemeProvider({ children }) {
  const [themeId, setThemeId] = useState(readStoredTheme)

  const theme = useMemo(
    () => THEMES.find((t) => t.id === themeId) ?? THEMES[0],
    [themeId],
  )

  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', theme.id)
    root.classList.toggle('dark', theme.mode === 'dark')
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme.metaColor)
    try {
      localStorage.setItem(STORAGE_KEY, theme.id)
    } catch {
      // ignore storage quota / privacy mode failures
    }
  }, [theme])

  const setTheme = useCallback((next) => {
    const mapped = LEGACY_MAP[next] ?? next
    if (VALID_IDS.has(mapped)) setThemeId(mapped)
  }, [])

  const value = useMemo(
    () => ({ theme, themeId: theme.id, setTheme, themes: THEMES }),
    [theme, setTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
