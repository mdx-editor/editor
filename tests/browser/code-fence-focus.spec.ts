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
    await page.keyboard.type('inside')
    await expect(code).toBeFocused()
    await expect(code).toHaveText('inside')
  })
}

test('text after a fence becomes the code', async ({ page }) => {
  for (let i = 0; i < 'start'.length; i++) {
    await page.keyboard.press('ArrowLeft')
  }
  await page.keyboard.type('```js ')
  const code = page.locator('.cm-content')
  await expect(code).toBeFocused()
  await page.keyboard.type('re')
  await expect(code).toHaveText('restart')
})

for (const key of ['Backspace', 'Shift+Backspace', 'Delete', 'ControlOrMeta+Delete']) {
  test(`${key} removes only the empty block and leaves an editable caret`, async ({ page }) => {
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('next')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.type('```js ')
    const code = page.locator('.cm-content')
    await expect(code).toBeFocused()
    await page.keyboard.press(key)
    await expect(code).toHaveCount(0)
    const editor = page.locator('.mdxeditor-root-contenteditable [contenteditable="true"]').first()
    await expect(editor).toBeFocused()
    await expect(editor.locator('p')).toHaveText(['start', 'next'])
    await page.keyboard.type('X')
    await expect(editor.locator('p')).toHaveText(key.endsWith('Backspace') ? ['startX', 'next'] : ['start', 'Xnext'])
  })
}
