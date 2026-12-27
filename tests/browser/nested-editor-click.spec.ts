import { expect, test, type Page } from '@playwright/test'

test('saves text typed after a click in the padding of a table cell', async ({ page }) => {
  await page.goto('/?story=table-history--committed-cells&mode=preview')
  const cell = page.locator('tbody tr:nth-child(2) > :nth-child(2)')
  await expect(cell).toHaveText('c')
  const box = (await cell.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 3)
  await page.keyboard.type('x')
  await expect(cell).toHaveText('cx')
  await page.getByText('Outside the table.', { exact: true }).click()
  await expect(page.getByLabel('Current Markdown')).toContainText('| cx |')
})

async function openNestedNote(page: Page) {
  await page.goto('/?story=directives--admonitions&mode=preview')
  await page.getByRole('radio', { name: 'Source mode', exact: true }).click()
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('::::note\n:::tip\nin\n:::\n::::\n\nend')
  await page.getByRole('radio', { name: /rich text/i }).click()
  await expect(page.getByText('in', { exact: true })).toBeVisible()
}

test('clicking outside a tip in a note keeps Redo available when Undo remounts the tip', async ({ page }) => {
  await openNestedNote(page)
  const tip = page.getByText(/^inX?$/)
  await tip.click()
  await page.keyboard.press('End')
  await page.keyboard.type('X')
  await page.getByText('end', { exact: true }).click()
  await expect(tip).toHaveText('inX')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(tip).toHaveText('in')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(tip).toHaveText('inX')
})

test('clicking the outer note padding focuses the inner editor containing the Firefox caret', async ({ page, browserName }) => {
  test.skip(browserName !== 'firefox', 'Firefox places the caret in the inner tip when the outer padding is clicked.')
  await openNestedNote(page)
  const note = page.locator('[data-lexical-decorator]').first()
  const box = (await note.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + 4)
  await expect(page.getByRole('textbox', { name: 'Component content' }).last()).toBeFocused()
  await page.keyboard.type('X')
  await page.getByText('end', { exact: true }).click()
  await page.getByRole('radio', { name: 'Source mode', exact: true }).click()
  await expect(page.locator('.cm-content').first()).toContainText('Xin')
})
