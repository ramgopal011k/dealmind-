import { expect, test } from '@playwright/test'

test('demo mode walks Today, Deals, Deal Brief, Customer Quote source viewer, and Portfolio without errors', async ({ page }) => {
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

  // 1. Load Today at /demo cleanly without external Supabase or Groq keys
  await page.goto('/demo')
  await expect(page).toHaveURL(/\/demo$/)
  await expect(page.getByText('Demo mode')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible()

  const primaryNav = page.getByRole('navigation', { name: 'Primary' })
  const navLinks = primaryNav.getByRole('link')
  await expect(navLinks).toHaveCount(4)

  // Verify ranked open deals list renders
  const focusList = page.getByRole('list', { name: 'Deals needing focus' })
  await expect(focusList).toBeVisible()
  await expect(focusList.getByRole('listitem').first()).toBeVisible()

  // 2. Navigate to /demo/deals via primary navigation
  await primaryNav.locator('a[href="/demo/deals"]').click()
  await expect(page).toHaveURL(/\/demo\/deals$/)
  await expect(page.getByRole('heading', { name: 'Deals', exact: true })).toBeVisible()

  // 3. Open Acme Technologies deal from the pipeline list
  const acmeLink = page.locator('main a[href="/demo/deals/deal-acme"]').first()
  await expect(acmeLink).toBeVisible()
  await acmeLink.click()
  await expect(page).toHaveURL(/\/demo\/deals\/deal-acme$/)
  await expect(page.getByRole('heading', { name: 'Acme Technologies', exact: true })).toBeVisible()

  // 4. Verify saved Brief renders automatically and click a Customer Quote
  const briefSection = page.locator('section[aria-label="Brief"]')
  await expect(briefSection).toBeVisible()
  const quoteButton = briefSection.getByRole('button', { name: /Source/i }).first()
  await expect(quoteButton).toBeVisible()
  await quoteButton.click()

  const sourceDialog = page.getByRole('dialog', { name: 'Source interaction' })
  await expect(sourceDialog).toBeVisible()
  await expect(sourceDialog.locator('mark[data-highlighted="true"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sourceDialog).not.toBeVisible()

  // 5. Switch to the Timeline tab and verify the Interaction timeline renders with recorded Interactions
  await page.getByRole('tab', { name: 'Timeline' }).click()
  const timeline = page.locator('section[aria-label="Interaction timeline"]')
  await expect(timeline).toBeVisible()
  await expect(timeline.locator('article').first()).toBeVisible()

  // 6. Navigate to /demo/portfolio cleanly
  await primaryNav.locator('a[href="/demo/portfolio"]').click()
  await expect(page).toHaveURL(/\/demo\/portfolio$/)
  await expect(page.getByRole('heading', { name: 'Portfolio', exact: true })).toBeVisible()
  await expect(page.getByText('Pipeline by stage')).toBeVisible()
  await expect(page.getByText('Risk exposure by deal')).toBeVisible()

  expect(consoleErrors, `Unexpected console errors:\n${consoleErrors.join('\n')}`).toEqual([])
  expect(pageErrors, `Unexpected page errors:\n${pageErrors.join('\n')}`).toEqual([])
})
