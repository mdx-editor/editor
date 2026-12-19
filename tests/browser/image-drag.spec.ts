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

  await page.route('https://picsum.photos/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" />' })
  )
  await page.goto(storyUrl)
  await expect(page.getByRole('img', { name: 'plain image' })).toBeVisible()

  // Browsers refuse a drop on the image unless something on the page accepts it, as a file drop zone around the editor does.
  await page.evaluate(() => {
    document.addEventListener('dragover', (event) => {
      event.preventDefault()
    })
  })
})

test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? [], 'unexpected browser runtime errors').toEqual([])
})

test('keeps an image that is dropped onto itself', async ({ page }) => {
  const image = page.getByRole('img', { name: 'plain image' })
  const markdown = page.getByLabel('Linked image Markdown')

  await image.click()
  await image.dragTo(image, { sourcePosition: { x: 40, y: 40 }, targetPosition: { x: 120, y: 160 } })

  await expect(image).toHaveCount(1)
  await expect(markdown).toHaveText(
    /^A paragraph with some text\.\s+!\[plain image\]\(https:\/\/picsum\.photos\/200\/300\)\s+\[!\[linked image\]/
  )
})

test('keeps both images in place when the second selected image is dropped onto itself', async ({ page }) => {
  const first = page.getByRole('img', { name: 'plain image' })
  const second = page.getByRole('img', { name: 'linked image' })
  const markdown = page.getByLabel('Linked image Markdown')
  const original = await markdown.innerText()

  await first.click()
  await second.click({ modifiers: ['Shift'] })
  await second.dragTo(second, { sourcePosition: { x: 40, y: 40 }, targetPosition: { x: 120, y: 160 } })

  await expect(markdown).toHaveText(original)
})

test('moves only the dragged image when two images are selected', async ({ page }) => {
  const first = page.getByRole('img', { name: 'plain image' })
  const second = page.getByRole('img', { name: 'linked image' })
  const paragraph = page.getByText('A paragraph with some text.', { exact: true })

  await first.click()
  await second.click({ modifiers: ['Shift'] })
  await second.dragTo(paragraph, { sourcePosition: { x: 40, y: 40 }, targetPosition: { x: 1, y: 8 } })

  await expect(page.getByLabel('Linked image Markdown')).toHaveText(/!\[linked image\].*A paragraph with some text\..*!\[plain image\]/s)
  await expect(first).toHaveCount(1)
  await expect(second).toHaveCount(1)
})
