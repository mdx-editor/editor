import { expect, test, type Page } from '@playwright/test'

const storyUrl = '/?story=bug-953--full-height-opt-in-class&mode=preview'
const runtimeErrors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  runtimeErrors.set(page, errors)
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`)
  })

  await page.goto(storyUrl)
  await expect(page.getByRole('heading', { name: 'Full-height editor' })).toBeVisible()
})

test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? [], 'unexpected browser runtime errors').toEqual([])
})

test('keeps the link dialog anchored while the full-height editor scrolls', async ({ page }) => {
  const editor = page.locator('.mdxeditor.mdxeditor-full-height')
  const scroller = editor.locator('.mdxeditor-root-contenteditable')
  const link = editor.getByRole('link', { name: 'scroll target' })

  await expect.poll(() => scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)

  await link.click()
  const preview = page.getByTestId('link-dialog-preview')
  await expect(preview).toBeVisible()

  const initialLinkBox = await link.boundingBox()
  const initialPreviewBox = await preview.boundingBox()
  expect(initialLinkBox).not.toBeNull()
  expect(initialPreviewBox).not.toBeNull()

  await scroller.evaluate((element) => element.scrollTo({ top: 80 }))

  await expect
    .poll(async () => {
      const linkBox = await link.boundingBox()
      const previewBox = await preview.boundingBox()
      if (!linkBox || !previewBox || !initialLinkBox || !initialPreviewBox) return false
      return linkBox.y < initialLinkBox.y - 40 && previewBox.y < initialPreviewBox.y - 40
    })
    .toBe(true)
})

for (const layout of ['container-type:inline-size', 'transform:scale(0.8);transform-origin:top left']) {
  test(`anchors the link preview in an offset host with ${layout}`, async ({ page }) => {
    const editor = page.locator('.mdxeditor.mdxeditor-full-height')
    await editor.evaluate((node, layout) => {
      node.parentElement!.style.cssText = `margin:100px 0 0 120px;overflow:auto;${layout}`
      node.style.flex = '0 0 100vh'
    }, layout)
    const link = editor.getByRole('link', { name: 'scroll target' })
    await link.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const offsetError = async () => {
      const target = await link.boundingBox()
      const box = await dialog.boundingBox()
      if (!target || !box) return Infinity
      // Radix adds the 5px arrow to the configured 5px offset.
      return Math.abs(box.y - target.y - target.height - 10)
    }
    await expect.poll(offsetError).toBeLessThan(2)
    const scrollTop = await editor.evaluate((node) => {
      const host = node.parentElement!
      host.scrollTop += 30
      return host.scrollTop
    })
    expect(scrollTop).toBeGreaterThan(0)
    await expect.poll(offsetError).toBeLessThan(2)
  })
}
