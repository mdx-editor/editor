import { expect, test, type Page } from '@playwright/test'

const storyUrl = '/?story=basics--table&mode=preview'
const runtimeErrors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  runtimeErrors.set(page, errors)
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`)
  })

  await page.goto(storyUrl)
  await expect(page.getByRole('button', { name: 'Column menu' })).toHaveCount(3)
})

test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? [], 'unexpected browser runtime errors').toEqual([])
})

test('inserts a column to the left without locking the editor', async ({ page }) => {
  const columnMenus = page.getByRole('button', { name: 'Column menu' })

  await columnMenus.first().click()
  await page.getByRole('button', { name: 'Insert a column to the left of this one' }).click()
  await expect(columnMenus).toHaveCount(4)
})

test('inserts a column to the right without locking the editor', async ({ page }) => {
  const columnMenus = page.getByRole('button', { name: 'Column menu' })

  await columnMenus.first().click()
  await page.getByRole('button', { name: 'Insert a column to the right of this one' }).click()
  await expect(columnMenus).toHaveCount(4)
})

for (const { side, headers } of [
  { side: 'left', headers: ['Syntax', '', 'Description', 'Profit'] },
  { side: 'right', headers: ['', 'Syntax', 'Description', 'Profit'] }
]) {
  test(`inserts an unaligned column on the physical ${side} in RTL`, async ({ page }) => {
    await page.locator('.mdxeditor').evaluate((element) => element.setAttribute('dir', 'rtl'))
    await page.getByRole('button', { name: 'Column menu' }).first().click()
    await page.getByRole('button', { name: `Insert a column to the ${side} of this one` }).click()

    await expect(page.locator('tbody tr:first-child > th:not([data-tool-cell])')).toHaveText(headers)

    await page.keyboard.press('Escape')
    await page.getByRole('radio', { name: 'Source mode', exact: true }).click()
    const alignmentRow = page.locator('.mdxeditor-source-editor .cm-line').filter({ hasText: /^\|[\s:|-]+\|$/ })
    await expect(alignmentRow).toHaveText(/^\|\s*-+\s*\|\s*-+\s*\|\s*-+\s*\|\s*-+:\s*\|$/)
  })
}

test('follows CSS direction until an explicit alignment is selected', async ({ page }) => {
  await page.locator('.mdxeditor').evaluate((element) => element.setAttribute('style', 'direction: rtl'))
  await expect(page.locator('.mdxeditor-toolbar')).toHaveAttribute('dir', 'rtl')
  const paragraph = page.locator('tbody th p').filter({ hasText: 'Syntax' })
  await expect(paragraph).toHaveCSS('direction', 'ltr')
  await expect(paragraph).toHaveCSS('text-align', 'right')

  await page.getByRole('button', { name: 'Column menu' }).first().click()
  const alignRight = page.getByTitle('Align right', { exact: true })
  await expect(alignRight).toHaveAttribute('aria-checked', 'false')
  await alignRight.click()
  await expect(alignRight).toHaveAttribute('aria-checked', 'true')

  await page.keyboard.press('Escape')
  await page.getByRole('radio', { name: 'Source mode', exact: true }).click()
  const alignmentRow = page.locator('.mdxeditor-source-editor .cm-line').filter({ hasText: /^\|[\s:|-]+\|$/ })
  await expect(alignmentRow).toHaveText(/^\|\s*-+:\s*\|\s*-+\s*\|\s*-+:\s*\|$/)
})
