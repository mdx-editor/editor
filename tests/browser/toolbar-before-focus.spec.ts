import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/?story=toolbar--basics&mode=preview')
  await expect(page.getByText('Contrary to popular belief')).toBeVisible()
  await expect(page.locator('body')).toBeFocused()
})

for (const { role, name, result } of [
  { role: 'button', name: 'Bold', result: 'p:last-child strong' },
  { role: 'radio', name: 'Bulleted list', result: 'ul:last-child li' },
  { role: 'button', name: 'Insert thematic break', result: 'hr + p:last-child' }
] as const) {
  test(`${name} works at the end of the document before the editor has had focus`, async ({ page }) => {
    await page.getByRole(role, { name, exact: true }).click()
    const editable = page.getByRole('textbox', { name: 'editable markdown', exact: true })
    await expect(editable).toBeFocused()
    await page.keyboard.type('typed next')
    await expect(editable.locator(`> ${result}`)).toHaveText(/typed next$/)
  })
}

test('formatting buttons expose independent pressed states', async ({ page }) => {
  const bold = page.getByRole('button', { name: 'Bold', exact: true })
  const italic = page.getByRole('button', { name: 'Italic', exact: true })
  await expect(bold).toHaveAttribute('aria-pressed', 'false')
  await expect(italic).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'Underline', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'Strikethrough', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await bold.press('Space')
  await italic.click()
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  await expect(italic).toHaveAttribute('aria-pressed', 'true')
  await bold.click()
  await expect(bold).toHaveAttribute('aria-pressed', 'false')
  await expect(italic).toHaveAttribute('aria-pressed', 'true')
})

test('the block type can be changed before the editor has had focus', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Block type', exact: true }).click()
  await page.getByRole('option', { name: 'Heading 2', exact: true }).click()
  await expect(page.locator('h2:last-child')).toHaveText(/^Contrary to popular belief/)
})
