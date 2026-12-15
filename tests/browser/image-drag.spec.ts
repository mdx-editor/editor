import { expect, test, type Page } from '@playwright/test'

const storyUrl = '/?story=images--image-with-link-dialog&mode=preview'
const runtimeErrors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  runtimeErrors.set(page, errors)
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`)
  })

  await page.goto(storyUrl)
  await expect(page.getByRole('img', { name: 'plain image' })).toBeVisible()
})

test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? [], 'unexpected browser runtime errors').toEqual([])
})

test('keeps an image that is dropped onto itself', async ({ page }) => {
  const image = page.getByRole('img', { name: 'plain image' })
  const markdown = page.getByLabel('Linked image Markdown')

  // Browsers refuse a drop on the image unless something on the page accepts it, as a file drop zone around the editor does.
  await page.evaluate(() => {
    document.addEventListener('dragover', (event) => {
      event.preventDefault()
    })
  })

  await image.click()
  await image.dragTo(image, { sourcePosition: { x: 40, y: 40 }, targetPosition: { x: 120, y: 160 } })

  await expect(image).toHaveCount(1)
  await expect(markdown).toHaveText(
    /^A paragraph with some text\.\s+!\[plain image\]\(https:\/\/picsum\.photos\/200\/300\)\s+\[!\[linked image\]/
  )
})
