import { describe, expect, it } from 'vitest'
import { resolveApiConfig } from './api'

describe('resolveApiConfig', () => {
  it('fails closed without calling localhost when VITE_API_BASE_URL is unset in production', () => {
    const config = resolveApiConfig({ PROD: true, DEV: false, VITE_API_BASE_URL: undefined })
    expect(config.configured).toBe(false)
    expect(config.apiBase).toBe('')
    expect(config.error).toMatch(/VITE_API_BASE_URL/i)
    expect(config.error).not.toMatch(/localhost:8000/i)
  })

  it('treats explicitly empty VITE_API_BASE_URL as same-origin in production', () => {
    const config = resolveApiConfig({ PROD: true, DEV: false, VITE_API_BASE_URL: '' })
    expect(config.configured).toBe(true)
    expect(config.apiBase).toBe('')
    expect(config.error).toBeNull()
  })

  it('trims whitespace and trailing slash from configured production URL', () => {
    const config = resolveApiConfig({
      PROD: true,
      DEV: false,
      VITE_API_BASE_URL: ' https://api.dealmind.app/ ',
    })
    expect(config.configured).toBe(true)
    expect(config.apiBase).toBe('https://api.dealmind.app')
    expect(config.error).toBeNull()
  })

  it('defaults to localhost:8000 in local dev when VITE_API_BASE_URL is unset', () => {
    const config = resolveApiConfig({ PROD: false, DEV: true, VITE_API_BASE_URL: undefined })
    expect(config.configured).toBe(true)
    expect(config.apiBase).toBe('http://localhost:8000')
    expect(config.error).toBeNull()
  })
})
