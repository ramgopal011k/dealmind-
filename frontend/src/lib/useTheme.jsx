import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'

export const THEMES = [
  {
    id: 'obsidian',
    name: 'Obsidian',
    description: 'Deep carbon with violet and emerald accents',
    mode: 'dark',
    metaColor: '#08090c',
    swatches: ['#08090c', '#11141a', '#7b77ff', '#3ddc97'],
    chart: {
      ink2: '#c4cad6',
      ink3: '#9099aa',
      raised: '#171b23',
      line: '#232833',
      grid: 'rgba(255, 255, 255, 0.07)',
      c1: '#7b77ff',
      c2: '#3ddc97',
      c3: '#f5b544',
      c4: '#60a5fa',
      c5: '#f76d7f',
      c6: '#9099aa',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    description: 'Cool slate-navy with sky and teal highlights',
    mode: 'dark',
    metaColor: '#060d18',
    swatches: ['#060d18', '#0d192b', '#38bdf8', '#2dd4bf'],
    chart: {
      ink2: '#bcd0e6',
      ink3: '#86a3c4',
      raised: '#13253e',
      line: '#1e334f',
      grid: 'rgba(148, 206, 255, 0.1)',
      c1: '#38bdf8',
      c2: '#2dd4bf',
      c3: '#fbbf24',
      c4: '#818cf8',
      c5: '#fb7185',
      c6: '#86a3c4',
    },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'Warm charcoal with amber and emerald tones',
    mode: 'dark',
    metaColor: '#0c0c0b',
    swatches: ['#0c0c0b', '#171714', '#f59e0b', '#34d399'],
    chart: {
      ink2: '#cbc6b8',
      ink3: '#9c9688',
      raised: '#201f1b',
      line: '#2d2b26',
      grid: 'rgba(255, 244, 214, 0.08)',
      c1: '#f59e0b',
      c2: '#34d399',
      c3: '#fb923c',
      c4: '#a78bfa',
      c5: '#f87171',
      c6: '#9c9688',
    },
  },
  {
    id: 'daylight',
    name: 'Daylight',
    description: 'Crisp light workspace with high-contrast ink',
    mode: 'light',
    metaColor: '#f4f6fb',
    swatches: ['#f4f6fb', '#ffffff', '#5b54f1', '#0d9460'],
    chart: {
      ink2: '#334155',
      ink3: '#576378',
      raised: '#eef2f8',
      line: '#e1e6f0',
      grid: 'rgba(15, 23, 42, 0.08)',
      c1: '#5b54f1',
      c2: '#0d9460',
      c3: '#d97706',
      c4: '#2563eb',
      c5: '#e11d48',
      c6: '#64748b',
    },
  },
]

const STORAGE_KEY = 'dealmind.theme'
const VALID_IDS = new Set(THEMES.map((t) => t.id))

function readStoredTheme() {
  try {
    const val = localStorage.getItem(STORAGE_KEY)
    return val && VALID_IDS.has(val) ? val : 'obsidian'
  } catch {
    return 'obsidian'
  }
}

const ThemeContext = createContext(null)

export function ThemeProvider({ children }) {
  const [themeId, setThemeId] = useState(readStoredTheme)

  const theme = useMemo(
    () => THEMES.find((t) => t.id === themeId) ?? THEMES[0],
    [themeId],
  )

  // Synchronously update data-theme before paint so CSS vars match theme state immediately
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
    if (VALID_IDS.has(next)) setThemeId(next)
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
