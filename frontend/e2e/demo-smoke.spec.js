import { expect, test } from '@playwright/test'

test('demo mode navigates from overview to deal timeline and portfolio view without errors', async ({ page }) => {
  const consoleErrors = []
  const pageErrors = []

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text())
    }
  })
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
  })

  // 1. Load /demo cleanly without external Supabase or Groq keys
  await page.goto('/demo')
  await expect(page).toHaveURL(/\/demo$/)
  await expect(page.getByText('Demo mode')).toBeVisible()
  await expect(page.locator('main h1')).toBeVisible()

  const primaryNav = page.getByRole('navigation', { name: 'Primary' })

  // 2. Navigate to /demo/deals via primary navigation
  await primaryNav.locator('a[href="/demo/deals"]').click()
  await expect(page).toHaveURL(/\/demo\/deals$/)
  await expect(page.locator('main h1')).toBeVisible()

  // 3. Open a Deal from the pipeline list
  const dealLink = page.locator('main a[href^="/demo/deals/"]').first()
  await expect(dealLink).toBeVisible()
  const dealHref = await dealLink.getAttribute('href')
  await dealLink.click()
  await expect(page).toHaveURL((url) => url.pathname === dealHref)
  await expect(page.locator('main h1')).toBeVisible()

  // 4. Verify the Interaction timeline renders with recorded Interactions
  const timeline = page.locator('section[aria-label="Interaction timeline"]')
  await expect(timeline).toBeVisible()
  await expect(timeline.locator('article').first()).toBeVisible()

  // 5. Navigate to the intelligence / portfolio page cleanly
  const overviewLink = primaryNav.locator('a[href="/demo/portfolio"], a[href="/demo/intelligence"]').first()
  await expect(overviewLink).toBeVisible()
  await overviewLink.click()
  await expect(page).toHaveURL(/\/demo\/(portfolio|intelligence)$/)
  await expect(page.locator('main h1')).toBeVisible()

  expect(consoleErrors, `Unexpected console errors:\n${consoleErrors.join('\n')}`).toEqual([])
  expect(pageErrors, `Unexpected page errors:\n${pageErrors.join('\n')}`).toEqual([])
})
