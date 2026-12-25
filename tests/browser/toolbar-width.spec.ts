import { expect, test } from '@playwright/test'

test('toolbar wraps at the editor width in block, flex and grid layouts', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?story=toolbar--basics&mode=preview')
  const toolbar = page.locator('.mdxeditor-toolbar')
  await expect(toolbar).toBeVisible()

  for (const display of ['block', 'flex', 'grid']) {
    await toolbar.evaluate((toolbar, display) => {
      const editor = toolbar.closest<HTMLElement>('.mdxeditor')!
      const host = editor.parentElement!
      host.style.display = display
      host.style.width = '390px'
    }, display)
    await expect(toolbar).toHaveCSS('flex-wrap', 'wrap')
    const dimensions = await toolbar.evaluate((toolbar) => ({
      editor: toolbar.parentElement!.offsetWidth,
      toolbar: toolbar.offsetWidth,
      content: toolbar.scrollWidth
    }))
    expect(dimensions, display).toEqual({ editor: 390, toolbar: 390, content: 390 })
  }

  for (const width of [768, 769]) {
    await toolbar.evaluate((toolbar, width) => {
      toolbar.closest<HTMLElement>('.mdxeditor')!.parentElement!.style.width = `${width}px`
    }, width)
    await expect(toolbar).toHaveCSS('flex-wrap', width === 768 ? 'wrap' : 'nowrap')
  }
})

test('an oversized toolbar control scrolls inside the toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/?story=toolbar--simple-toolbar&mode=preview')
  const toolbar = page.locator('.mdxeditor-toolbar')
  await expect(toolbar).toHaveCSS('flex-wrap', 'wrap')
  const dimensions = await toolbar.evaluate((toolbar) => {
    const button = document.createElement('button')
    button.textContent = 'BigNavMenu'
    button.style.minWidth = '600px'
    toolbar.appendChild(button)
    toolbar.scrollLeft = 100
    return { scroll: toolbar.scrollLeft, editor: toolbar.parentElement!.clientWidth, content: toolbar.parentElement!.scrollWidth }
  })
  expect(dimensions.scroll).toBeGreaterThan(0)
  expect(dimensions.content).toBe(dimensions.editor)
})

test('toolbar editors contribute their intrinsic width to dialogs and shrink-to-fit parents', async ({ page }) => {
  await page.goto('/?story=toolbar--simple-toolbar&mode=preview')
  const editor = page.locator('.mdxeditor').filter({ has: page.locator('.mdxeditor-toolbar') })
  await expect(editor).toBeVisible()
  const widths = await editor.evaluate((editor) => {
    const host = document.createElement('dialog')
    editor.before(host)
    host.append(editor)
    host.showModal()
    const dialog = editor.clientWidth
    host.close()
    host.style.cssText = 'display:inline-block;position:static;width:fit-content'
    return [dialog, editor.clientWidth]
  })
  for (const width of widths) expect(width).toBeGreaterThan(50)
})
