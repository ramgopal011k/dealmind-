import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { ThemeCards, ThemeDropdown } from '../components/ThemeSwitcher'
import { THEMES, ThemeProvider } from './useTheme'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CSS_PATH = path.resolve(__dirname, '../index.css')

function parseCssColor(value) {
  const trimmed = value.trim()
  const hex = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    let raw = hex[1]
    if (raw.length === 3) raw = raw.split('').map((c) => c + c).join('')
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16),
      a: 1,
    }
  }
  const rgba = trimmed.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i)
  if (rgba) {
    return {
      r: Number(rgba[1]),
      g: Number(rgba[2]),
      b: Number(rgba[3]),
      a: rgba[4] === undefined ? 1 : Number(rgba[4]),
    }
  }
  throw new Error(`Unsupported color format: ${value}`)
}

function composite(fg, bg) {
  const a = fg.a
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  }
}

function relativeLuminance({ r, g, b }) {
  const channel = (v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrastRatio(fgStr, bgStr, underBgStr = null) {
  const fg = parseCssColor(fgStr)
  let bg = parseCssColor(bgStr)
  if (bg.a < 1) {
    if (!underBgStr) throw new Error(`Translucent bg ${bgStr} requires underBgStr`)
    bg = composite(bg, parseCssColor(underBgStr))
  }
  const l1 = relativeLuminance(fg.a < 1 ? composite(fg, bg) : fg)
  const l2 = relativeLuminance(bg)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

function extractThemeVars(css, themeId) {
  const regex = new RegExp(`\\[data-theme="${themeId}"\\]\\s*\\{([^}]*)\\}`)
  const match = css.match(regex)
  if (!match) throw new Error(`Theme block [data-theme="${themeId}"] not found in index.css`)
  const vars = {}
  for (const line of match[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[line[1]] = line[2].trim()
  }
  return vars
}

describe('Paper / Ink theme system', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.classList.remove('dark')
  })

  it('defaults a fresh browser to Paper and exposes only Paper and Ink themes', async () => {
    const user = userEvent.setup()
    expect(THEMES.map((t) => t.id)).toEqual(['paper', 'ink'])
    expect(THEMES.map((t) => t.name)).toEqual(['Paper', 'Ink'])

    render(
      <ThemeProvider>
        <ThemeDropdown label />
        <ThemeCards />
      </ThemeProvider>,
    )

    expect(document.documentElement.getAttribute('data-theme')).toBe('paper')
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    // ThemeCards exposes only Paper and Ink
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(2)
    expect(radios[0]).toHaveTextContent('Paper')
    expect(radios[1]).toHaveTextContent('Ink')

    // ThemeDropdown menu exposes only Paper and Ink
    await user.click(screen.getByRole('button', { name: /Change theme/i }))
    const items = screen.getAllByRole('menuitemradio')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Paper')
    expect(items[1]).toHaveTextContent('Ink')

    // Switching to Ink sets data-theme="ink" and dark class
    await user.click(items[1])
    expect(document.documentElement.getAttribute('data-theme')).toBe('ink')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('maps stale saved theme IDs to Paper or Ink', () => {
    for (const stale of ['obsidian', 'midnight', 'graphite']) {
      localStorage.setItem('dealmind.theme', stale)
      const { unmount } = render(
        <ThemeProvider>
          <div>child</div>
        </ThemeProvider>,
      )
      expect(document.documentElement.getAttribute('data-theme')).toBe('ink')
      expect(document.documentElement.classList.contains('dark')).toBe(true)
      unmount()
    }

    localStorage.setItem('dealmind.theme', 'daylight')
    render(
      <ThemeProvider>
        <div>child</div>
      </ThemeProvider>,
    )
    expect(document.documentElement.getAttribute('data-theme')).toBe('paper')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('meets WCAG AA 4.5:1 contrast for muted text and Customer Quote highlight tokens on both Paper and Ink', () => {
    const css = fs.readFileSync(CSS_PATH, 'utf8')
    const paper = extractThemeVars(css, 'paper')
    const ink = extractThemeVars(css, 'ink')

    expect(paper['--dm-canvas'].toLowerCase()).toBe('#f6f7f8')
    expect(paper['--dm-panel'].toLowerCase()).toBe('#ffffff')
    expect(paper['--dm-ink'].toLowerCase()).toBe('#14171c')
    expect(paper['--dm-mark-bg'].toLowerCase()).toBe('#fde047')
    expect(paper['--dm-mark-ink'].toLowerCase()).toBe('#14171c')

    const checks = [
      ['Paper ink vs canvas', contrastRatio(paper['--dm-ink'], paper['--dm-canvas'])],
      ['Paper ink vs panel', contrastRatio(paper['--dm-ink'], paper['--dm-panel'])],
      ['Paper muted vs canvas', contrastRatio(paper['--dm-ink-3'], paper['--dm-canvas'])],
      ['Paper muted vs panel', contrastRatio(paper['--dm-ink-3'], paper['--dm-panel'])],
      ['Paper muted vs raised', contrastRatio(paper['--dm-ink-3'], paper['--dm-raised'])],
      ['Paper highlight', contrastRatio(paper['--dm-mark-ink'], paper['--dm-mark-bg'], paper['--dm-panel'])],
      ['Ink ink vs canvas', contrastRatio(ink['--dm-ink'], ink['--dm-canvas'])],
      ['Ink ink vs panel', contrastRatio(ink['--dm-ink'], ink['--dm-panel'])],
      ['Ink muted vs canvas', contrastRatio(ink['--dm-ink-3'], ink['--dm-canvas'])],
      ['Ink muted vs panel', contrastRatio(ink['--dm-ink-3'], ink['--dm-panel'])],
      ['Ink muted vs raised', contrastRatio(ink['--dm-ink-3'], ink['--dm-raised'])],
      ['Ink highlight over panel', contrastRatio(ink['--dm-mark-ink'], ink['--dm-mark-bg'], ink['--dm-panel'])],
      ['Ink highlight over raised', contrastRatio(ink['--dm-mark-ink'], ink['--dm-mark-bg'], ink['--dm-raised'])],
    ]

    for (const [label, ratio] of checks) {
      expect(ratio, `${label} contrast ratio was ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    }
  })
})
