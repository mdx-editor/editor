import { expect, test, type Page } from '@playwright/test'

const root = (page: Page) => page.locator('.mdxeditor-contenteditable-wrapper > [contenteditable]').first()
const block = (page: Page) => page.getByRole('combobox', { name: 'Block type' })
// On macOS, Home and End scroll the page and can leave the caret where it was.
const lineStart = process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home'
const lineEnd = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
})

test.beforeEach(async ({ page }) => {
  await page.route('https://example.com/dot.png', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" />' })
  )
  await page.goto('/?story=lexical-compatibility--selection-changes&mode=preview')
  await expect(page.getByText('Start', { exact: true })).toBeVisible()
})

for (const [marker, tag, label] of [
  ['## ', 'h2', 'Heading 2'],
  ['> ', 'blockquote', 'Quote'],
  ['- ', 'ul', 'Bulleted list'],
  ['1. ', 'ol', 'Numbered list']
]) {
  test('shows the toolbar state immediately after ' + marker, async ({ page }) => {
    const isList = tag === 'ul' || tag === 'ol'
    await page.getByText('Start', { exact: true }).click()
    await page.keyboard.press(lineEnd)
    await page.keyboard.press('Enter')
    await page.keyboard.type(marker)
    await expect(root(page).locator('> ' + tag)).toHaveCount(1)
    if (isList) {
      const toggle = page.getByRole('radio', { name: label })
      await expect(toggle).toBeChecked()
      await page.keyboard.press('Enter')
      await expect(toggle).not.toBeChecked()
    } else {
      await expect(block(page)).toHaveText(label)
      if (tag === 'h2') {
        await page.keyboard.type('Title')
        await page.keyboard.press('Enter')
        await expect(block(page)).toHaveText('Paragraph')
      }
    }
  })
}

test('updates nested toolbar controls without further typing', async ({ page }) => {
  await page.getByText('Inside', { exact: true }).click()
  await block(page).click()
  await page.getByRole('option', { name: 'Heading 2' }).click()
  await expect(page.locator('h2')).toHaveText('Inside')
  await expect(block(page)).toHaveText('Heading 2')
  const toggle = page.getByRole('radio', { name: 'Bulleted list' })
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect(page.locator('li')).toHaveText('Inside')
})

test('keeps CodeMirror commands on the owner when entered from a cell', async ({ page }) => {
  const code = page.locator('.cm-content')
  const picker = page.getByRole('combobox', { name: 'Code block language', exact: true })
  await page.getByText('Text', { exact: true }).click()
  await code.click()
  await page.keyboard.press('End')
  await page.keyboard.type('42')
  await expect(picker).toBeVisible()
  await picker.click()
  await page.getByRole('option', { name: 'JavaScript' }).click()
  await expect(page.getByLabel('Saved document')).toContainText('```js\ncode42')
  await expect(picker).toHaveText('JavaScript')
  await code.click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(root(page)).toBeFocused()
  await page.keyboard.type('exit')
  await expect(root(page).locator('> p').filter({ hasText: 'End' })).toContainText('exit')
  await expect(block(page)).toBeVisible()
})

test('enters CodeMirror from the block controls with the keyboard', async ({ page }) => {
  const code = page.locator('.cm-content')
  const picker = page.getByRole('combobox', { name: 'Code block language', exact: true })
  await page.getByRole('button', { name: 'Delete code block' }).focus()
  await page.keyboard.press('Tab')
  await expect(code).toBeFocused()
  await expect(picker).toHaveText('Plain text')
})

for (const length of [0, 3]) {
  test('keeps the link draft anchored to ' + (length ? 'partial text' : 'a caret') + ' on scroll', async ({ page }) => {
    const text = page.getByText('Start', { exact: true })
    await text.click()
    await page.keyboard.press(lineStart)
    await page.keyboard.press('ArrowRight')
    for (let i = 0; i < length; i++) await page.keyboard.press('Shift+ArrowRight')
    await page.getByRole('button', { name: 'Create link' }).click()
    const input = page.getByRole('dialog').getByRole('textbox').first()
    await input.fill('https://example.com/draft')
    const anchor = page.getByTestId('link-dialog-anchor')
    const before = (await anchor.boundingBox())!
    expect(before.x).toBeGreaterThan((await text.boundingBox())!.x)
    if (!length) expect(before.width).toBe(0)
    await text.evaluate((el) => {
      el.style.position = 'relative'
      el.style.top = '12px'
      window.dispatchEvent(new Event('scroll'))
    })
    await expect.poll(async () => (await anchor.boundingBox())?.y).toBe(before.y + 12)
    expect(await anchor.boundingBox()).toEqual({ ...before, y: before.y + 12 })
    await expect(input).toHaveValue('https://example.com/draft')
  })
}

test('keeps the highlight of an edited link on scroll', async ({ page }) => {
  // The image above the link moves it once it has loaded.
  await expect(page.getByRole('img', { name: 'dot' })).toBeVisible()
  const link = root(page).locator('a').first()
  await link.click()
  await page.getByRole('button', { name: 'Edit link URL' }).click()
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('https://example.com/link')
  const anchor = page.getByTestId('link-dialog-anchor')
  const before = (await anchor.boundingBox())!
  await link.evaluate((el) => {
    el.style.position = 'relative'
    el.style.top = '12px'
    window.dispatchEvent(new Event('scroll'))
  })
  await expect.poll(async () => (await anchor.boundingBox())?.y).toBe(before.y + 12)
  expect(await anchor.boundingBox()).toEqual({ ...before, y: before.y + 12 })
})

test('positions the preview when a created link is entered again', async ({ page }) => {
  const text = page.getByText('Start', { exact: true })
  await text.selectText()
  await page.getByRole('button', { name: 'Create link' }).click()
  const url = 'https://example.com/created'
  await page.getByRole('dialog').getByRole('textbox').first().fill(url)
  await page.getByRole('button', { name: 'Set URL' }).click()
  const preview = page.getByTestId('link-dialog-preview')
  await expect(preview).toHaveAttribute('href', url)
  await expect(preview).toBeVisible()
  const created = root(page).locator('a[href="' + url + '"]')
  const nearLink = async () => Math.abs((await preview.boundingBox())!.y - (await created.boundingBox())!.y)
  await expect.poll(nearLink).toBeLessThan(90)
  await page.getByRole('button', { name: 'Edit link URL' }).click()
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Anchor text' })).toHaveValue('Start')
  await page.getByRole('button', { name: 'Set URL' }).click()
  await expect(preview).toHaveAttribute('href', url)
  await root(page).locator('> p').filter({ hasText: 'Before' }).click()
  await page.keyboard.press(lineStart)
  await expect(preview).toBeHidden()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(preview).toBeVisible()
  await expect.poll(nearLink).toBeLessThan(90)
})

test('pastes the rich clipboard payload of a partial formatted link', async ({ page }) => {
  const link = root(page).locator('a').first()
  await link.click()
  await page.keyboard.press(lineStart)
  await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight')
  const copy = () =>
    root(page).evaluate((el) => {
      const data = new DataTransfer()
      const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: data })
      el.dispatchEvent(event)
      return Object.fromEntries(data.types.map((type) => [type, data.getData(type)]))
    })
  let payload: Record<string, string> = {}
  // Lexical reads the DOM selection again on a real copy shortcut, but a synthetic copy event
  // can arrive before the selectionchange event for the last key press.
  await expect
    .poll(async () => {
      payload = await copy()
      return payload['text/plain']
    })
    .toBe('orma')
  expect(payload['text/html']).toContain('https://example.com/link')
  await page.getByText('Destination', { exact: true }).click()
  await page.getByText('Destination', { exact: true }).evaluate((el) => {
    window.getSelection()!.collapse(el.firstChild, 11)
    document.dispatchEvent(new Event('selectionchange'))
  })
  await root(page).evaluate((el, payload) => {
    const data = new DataTransfer()
    for (const [type, value] of Object.entries(payload)) data.setData(type, value)
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    el.dispatchEvent(event)
  }, payload)
  await expect(page.getByLabel('Saved document')).toContainText('Destination[**orma**](https://example.com/link)')
})

test('preserves inline images, whole-document undo and read-only semantics', async ({ page }) => {
  const editor = root(page)
  const paragraph = editor.locator('> p').filter({ hasText: 'Before' })
  await editor.focus()
  await paragraph.evaluate((el) => {
    const text = el.firstElementChild!.firstChild!
    window.getSelection()!.collapse(text, text.textContent!.length)
    document.dispatchEvent(new Event('selectionchange'))
  })
  await page.keyboard.type('left')
  await expect(page.getByLabel('Saved document')).toContainText('Before left![dot]')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Delete')
  await expect(editor.locator('> *')).toHaveCount(1)
  await expect(editor.locator('> p')).toBeEmpty()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(paragraph.locator('img[alt="dot"]')).toHaveCount(1)
  await expect(editor.locator('hr')).toHaveCount(2)
  const toggle = page.getByRole('button', { name: 'Toggle read only' })
  await toggle.click()
  await expect(editor).toHaveAttribute('contenteditable', 'false')
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  await paragraph.click()
  await page.keyboard.type('blocked')
  await expect(editor).not.toContainText('blocked')
  await toggle.click()
  await expect(editor).toHaveAttribute('role', 'textbox')
  await expect(editor).not.toHaveAttribute('aria-readonly', 'true')
  await paragraph.getByText('after', { exact: false }).click()
  await page.keyboard.type('editable')
  await expect(paragraph).toContainText('editable')
})
