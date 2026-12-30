import { expect, test } from '@playwright/test'

test('takes only the triple-clicked item out of a list', async ({ page }) => {
  await page.goto('/?story=lexical-compatibility--selection-changes&mode=preview')
  await page.getByText('Start', { exact: true }).click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('- one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('two')
  await page.keyboard.press('Enter')
  await page.keyboard.type('three')
  const items = page.locator('li')
  await expect(items).toHaveText(['one', 'two', 'three'])

  await page.getByText('two', { exact: true }).click({ clickCount: 3 })
  const toggle = page.getByRole('radio', { name: 'Bulleted list' })
  await expect(toggle).toBeChecked()
  await toggle.click()

  await expect(items).toHaveText(['one', 'three'])
  await expect(page.locator('p', { hasText: 'two' })).toBeVisible()
  await expect(toggle).not.toBeChecked()
})
