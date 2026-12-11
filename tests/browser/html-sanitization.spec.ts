import { expect, test, type Page } from '@playwright/test'

const xssFlags = [
  '__xss_iframe_js',
  '__xss_srcdoc',
  '__xss_object',
  '__xss_hover',
  '__xss_toggle',
  '__xss_form',
  '__xss_table',
  '__xss_img',
  '__xss_img_export'
]

async function readXssFlags(page: Page) {
  return page.evaluate((flags) => flags.filter((flag) => flag in window), xssFlags)
}

// Payloads can fire on load, on a later tick (iframe navigation, image error) or on hover.
async function giveScriptsAChance(page: Page) {
  await page.mouse.move(200, 200)
  await page.mouse.move(300, 300)
  await page.waitForTimeout(1000)
}

test('untrusted HTML in markdown does not run script', async ({ page }) => {
  await page.goto('/?story=html-sanitization--untrusted-html&mode=preview')
  await expect(page.getByText('hover target')).toBeVisible()
  await expect(page.getByText('nested')).toBeVisible()
  await page.getByText('hover target').hover()
  await giveScriptsAChance(page)

  expect(await readXssFlags(page)).toEqual([])
  await expect(page.locator('[contenteditable] iframe, [contenteditable] object')).toHaveCount(0)
})

test('raw HTML images with suppressed HTML processing do not run script', async ({ page }) => {
  await page.goto('/?story=html-sanitization--suppressed-html-image&mode=preview')
  await expect(page.locator('[contenteditable] [data-editor-block-type="image"]')).toHaveCount(1)
  await giveScriptsAChance(page)

  expect(await readXssFlags(page)).toEqual([])
})

test('exporting an image with HTML attributes does not run script', async ({ page }) => {
  await page.goto('/?story=html-sanitization--exported-image&mode=preview')
  await expect(page.locator('[contenteditable] [data-editor-block-type="image"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Export markdown' }).click()
  await expect(page.getByLabel('Exported markdown')).toContainText('onerror="window.__xss_img_export=1"')
  await giveScriptsAChance(page)

  expect(await readXssFlags(page)).toEqual([])
})

test('allowed iframes render with unsafe attributes removed, in nested editors too', async ({ page }) => {
  await page.goto('/?story=html-sanitization--allowed-iframe&mode=preview')
  await expect(page.locator('iframe[title="allowed embed"]')).toHaveAttribute('src', 'https://example.invalid/embed')
  await expect(page.locator('iframe[title="cell embed"]')).toHaveAttribute('src', 'https://example.invalid/cell')
  await expect(page.locator('iframe[title="javascript embed"]')).not.toHaveAttribute('src')
  await expect(page.locator('iframe[title="srcdoc embed"]')).not.toHaveAttribute('srcdoc')
  await giveScriptsAChance(page)

  expect(await readXssFlags(page)).toEqual([])
})
