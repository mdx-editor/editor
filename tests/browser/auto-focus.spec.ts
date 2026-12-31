import { expect, test } from '@playwright/test'

test('autoFocus puts the caret at the start of the text when the page opens', async ({ page }) => {
  await page.goto('/?story=basics--bare&mode=preview')
  const editable = page.getByRole('textbox', { name: 'editable markdown' })
  await expect(editable).toBeFocused()
  await page.keyboard.type('Oh, ')
  await expect(editable).toHaveText(/^Oh, Hello world/)
})

test('an editor without autoFocus leaves the focus alone', async ({ page }) => {
  await page.goto('/?story=link-dialog--basics&mode=preview')
  await expect(page.getByRole('link', { name: 'link', exact: true })).toBeVisible()
  await expect(page.locator('body')).toBeFocused()
})
