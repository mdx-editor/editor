import { expect, test } from '@playwright/test'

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
