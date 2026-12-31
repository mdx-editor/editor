import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/?story=nested-controls--editing&mode=preview')
})

test('locking protects code, expressions and both property dialogs', async ({ page }) => {
  const markdown = page.getByLabel('Current Markdown')
  const code = page.locator('.cm-content')
  const expression = page.locator('.mdxeditor input').first()
  const properties = page.getByRole('button', { name: /Edit tag properties/i })
  await expect(properties).toHaveCount(2)
  await expect(code).toBeVisible()
  const before = await markdown.textContent()
  await page.getByRole('button', { name: 'Lock', exact: true }).click()
  await expect(properties.first()).toBeDisabled()
  await expect(properties.last()).toBeDisabled()
  await expression.focus()
  await page.keyboard.type('x')
  await expect(expression).toHaveValue('user.name')
  await code.click()
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Delete')
  await expect(code).toBeVisible()
  await expect(markdown).toHaveText(before!)
  await page.getByRole('button', { name: 'Unlock' }).click()
  await expression.focus()
  await expression.evaluate((el: HTMLInputElement) => el.setSelectionRange(0, 0))
  await page.keyboard.press('Delete')
  await expect(markdown).toContainText('{ser.name}')
  await properties.first().click()
  await page.locator('form input').fill('after')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(markdown).toContainText('title="after"')
})

test('inline paragraphs retain text on blur', async ({ page }) => {
  const inner = page.locator('.mdxeditor [contenteditable=true] [contenteditable=true]').first()
  await inner.click()
  await inner.evaluate((el) => {
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
  })
  await page.keyboard.press('Enter')
  await page.keyboard.type('later')
  await page.getByLabel('Current Markdown').click()
  await expect(page.getByLabel('Current Markdown')).toContainText(':tag[one later]')
})

for (const key of ['ArrowUp', 'ArrowDown']) {
  test('leaves a code block with two presses of ' + key, async ({ page }) => {
    const code = page.locator('.cm-content')
    await code.click()
    await page.keyboard.press(key)
    await expect(code).toBeFocused()
    await page.keyboard.press(key)
    await expect(page.locator('.mdxeditor [contenteditable=true]').first()).toBeFocused()
  })
}

test('replaces markdown while an inner admonition is focused', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`)
  })
  await page.goto('/?story=nested-controls--replace-markdown-while-nested-focused&mode=preview')
  const editor = page.locator('.mdxeditor')
  const editable = editor.locator('[contenteditable=true]')
  await expect(editable).toHaveCount(3)
  await editable.nth(2).click()
  await page.keyboard.type('typed')
  await page.getByRole('button', { name: 'Replace markdown' }).click()
  await expect(editable).toHaveCount(1)
  await expect(editable.first()).toHaveText('changed')
  expect(errors).toEqual([])
})

test('keeps the nested edit in onChange when focus returns to the root', async ({ page }) => {
  await page.goto('/?story=nested-controls--replace-markdown-while-nested-focused&mode=preview')
  const editable = page.locator('.mdxeditor [contenteditable=true]')
  await editable.nth(2).click()
  await page.keyboard.type('typed')
  const change = page.getByLabel('Last change')
  await expect(change).toContainText('typed')
  await page.getByRole('button', { name: 'Focus root' }).click()
  await expect(editable.first()).toBeFocused()
  await expect(change).toContainText('typed')
})
