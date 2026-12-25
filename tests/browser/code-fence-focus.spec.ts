import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/?story=toolbar--basics&mode=preview')
  const editor = page.locator('.mdxeditor-root-contenteditable [contenteditable="true"]').first()
  await editor.locator('h1, h2, p').first().click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('Delete')
  await page.keyboard.type('start')
  await expect(editor).toHaveText('start')
})

for (const key of ['Space', 'Enter']) {
  test(`typing continues inside a code block started with a fence and ${key} on the last line`, async ({ page }) => {
    await page.keyboard.press('Enter')
    await page.keyboard.type('```js')
    await page.keyboard.press(key)
    const code = page.locator('.cm-content')
    await expect(code).toBeFocused()
    await page.keyboard.type('inside')
    await expect(code).toHaveText('inside')
  })
}
