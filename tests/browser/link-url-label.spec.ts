import { expect, test } from '@playwright/test'

for (const story of ['editor-in-a-form', 'basics']) {
  test(`clicking the URL label focuses the link field (${story})`, async ({ page }) => {
    await page.goto(`/?story=link-dialog--${story}&mode=preview`)
    await page.getByRole('link', { name: /^link$/i }).click()
    await page.getByRole('button', { name: 'Edit link URL' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Link title').click()
    await dialog.getByText('URL', { exact: true }).click()
    await expect(dialog.getByLabel('URL', { exact: true })).toBeFocused()
  })
}
