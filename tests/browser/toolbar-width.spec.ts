import { expect, test } from '@playwright/test'

test('toolbar wraps at the editor width in block, flex and grid layouts', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?story=toolbar--basics&mode=preview')
  const toolbar = page.locator('.mdxeditor-toolbar')
  await expect(toolbar).toBeVisible()

  for (const display of ['block', 'flex', 'grid']) {
    const dimensions = await toolbar.evaluate((toolbar, display) => {
      const editor = toolbar.closest<HTMLElement>('.mdxeditor')!
      const host = editor.parentElement!
      host.style.display = display
      host.style.width = '390px'
      return { editor: editor.offsetWidth, toolbar: toolbar.offsetWidth, content: toolbar.scrollWidth }
    }, display)
    expect(dimensions, display).toEqual({ editor: 390, toolbar: 390, content: 390 })
    await expect(toolbar).toHaveCSS('flex-wrap', 'wrap')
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
