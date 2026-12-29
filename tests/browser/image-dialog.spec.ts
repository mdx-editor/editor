import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

for (const story of ['image-with-no-backend', 'image-dimensions-example']) {
  test(`keeps the image dialog on screen at phone width (${story})`, async ({ page }) => {
    await page.goto(`/?story=images--${story}&mode=preview`)
    await page.getByRole('button', { name: 'Insert image' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading')).toBeInViewport({ ratio: 1 })
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 })
    if (story === 'image-dimensions-example') {
      await expect(dialog.getByLabel('Height:')).toBeInViewport({ ratio: 1 })
    }
  })
}
