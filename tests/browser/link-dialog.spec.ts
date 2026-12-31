import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 320, height: 640 } })

test('fits the link form and preview on a narrow screen', async ({ page }) => {
  await page.goto('/?story=link-dialog--basics&mode=preview')
  await page.getByRole('link', { name: 'link', exact: true }).click()
  await page.getByRole('button', { name: 'Edit link URL' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox').fill('https://')
  for (const element of [
    dialog.getByRole('button', { name: 'toggle menu' }),
    dialog.getByRole('option', { name: 'https://msn.com/' }),
    dialog.getByRole('button', { name: 'Cancel change' })
  ]) {
    await expect(element).toBeInViewport({ ratio: 1 })
  }
  await dialog.getByRole('combobox').fill('https://example.com/a-long-path/that-does-not-fit')
  await dialog.getByRole('button', { name: 'Set URL' }).click()
  await expect(dialog.getByRole('button', { name: 'Remove link' })).toBeInViewport({ ratio: 1 })
})

test('creates a link at the end of the document before the editor has had focus', async ({ page }) => {
  await page.goto('/?story=toolbar--conditional-toolbar&mode=preview')
  await expect(page.getByText('hello world', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Create link' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('URL', { exact: true }).fill('https://example.com/')
  await dialog.getByLabel('Anchor text').fill('docs')
  await dialog.getByRole('button', { name: 'Set URL' }).click()
  const paragraph = page.getByRole('textbox', { name: 'editable markdown' }).locator('p')
  await expect(paragraph).toHaveText('hello worlddocs')
  await expect(paragraph.getByRole('link', { name: 'docs' })).toHaveAttribute('href', 'https://example.com/')
})
