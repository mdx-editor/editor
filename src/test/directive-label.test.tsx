import { act, render, waitFor } from '@testing-library/react'
import {
  $createLineBreakNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  BLUR_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  getNearestEditorFromDOMNode,
  type LexicalEditor
} from 'lexical'
import React from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import { AdmonitionDirectiveDescriptor } from '../directive-editors/AdmonitionDirectiveDescriptor'
import { GenericDirectiveEditor } from '../directive-editors/GenericDirectiveEditor'
import { MDXEditor, type MDXEditorMethods } from '../MDXEditor'
import { type DirectiveDescriptor, directivesPlugin } from '../plugins/directives'
import { imagePlugin } from '../plugins/image'
import { $isImageNode } from '../plugins/image/ImageNode'

const asideDirectiveDescriptor: DirectiveDescriptor = {
  name: 'aside',
  type: 'containerDirective',
  testNode: (node) => node.name === 'aside',
  attributes: ['id', 'class'],
  hasChildren: true,
  Editor: GenericDirectiveEditor
}

async function renderDirective(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  const onError = vi.fn()
  const { container, unmount } = render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      onError={onError}
      plugins={[imagePlugin(), directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor, asideDirectiveDescriptor] })]}
    />
  )
  expect(onError).not.toHaveBeenCalled()
  await waitFor(() => {
    expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(2)
  })
  const element = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[1]
  return { ref, unmount, element, editor: getNearestEditorFromDOMNode(element)! }
}

function editAndLeave(element: HTMLElement, editor: LexicalEditor, edit: () => void) {
  act(() => {
    element.focus()
  })
  act(() => {
    editor.update(edit, { discrete: true, tag: SKIP_DOM_SELECTION_TAG })
  })
  act(() => {
    editor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur'))
  })
}

async function expectToReload(markdown: string, title: string) {
  const { ref, unmount, element, editor } = await renderDirective(markdown)
  expect(element.firstElementChild).toHaveProperty('textContent', title)
  editAndLeave(element, editor, () => {
    $getRoot().selectEnd()
  })
  expect(ref.current!.getMarkdown()).toBe(markdown)
  unmount()
}

function $setCode(value: string) {
  $setText('first', value)
  const text = $getRoot().getFirstDescendant()
  if (!$isTextNode(text)) throw new Error('Expected directive text')
  text.toggleFormat('code')
}

function $setText(position: 'first' | 'last', value: string) {
  const text = position === 'first' ? $getRoot().getFirstDescendant() : $getRoot().getLastDescendant()
  if (!$isTextNode(text)) throw new Error('Expected directive text')
  text.setTextContent(value)
}

function $getTitle() {
  const title = $getRoot().getFirstChild()
  if (!$isElementNode(title)) throw new Error('Expected directive title')
  return title
}

const note = ':::note[Read this first]\nBody text.\n:::'

describe('container directive title', () => {
  beforeAll(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = vi.fn()
      }
    )
    // jsdom can't measure text, and Lexical measures the caret when an editor gets focus.
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() })
  })

  afterAll(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  })

  it('stays the same after a click in and out', async () => {
    const { ref, element, editor } = await renderDirective(note)
    editAndLeave(element, editor, () => {
      $getRoot().selectEnd()
    })
    expect(ref.current!.getMarkdown()).toBe(note)
  })

  it.each([
    ['an admonition', note, ':::note[Read this first]\nChanged.\n:::'],
    ['a custom directive', ':::aside[My **title**]{#id .cls}\nBody text.\n:::', ':::aside[My **title**]{#id .cls}\nChanged.\n:::']
  ])('is kept when the body of %s is edited', async (_, markdown, expected) => {
    const { ref, unmount, element, editor } = await renderDirective(markdown)
    editAndLeave(element, editor, () => {
      $setText('last', 'Changed.')
    })
    expect(ref.current!.getMarkdown()).toBe(expected)
    unmount()
    const reloaded = await renderDirective(expected)
    editAndLeave(reloaded.element, reloaded.editor, () => {
      $getRoot().selectEnd()
    })
    expect(reloaded.ref.current!.getMarkdown()).toBe(expected)
  })

  it('can be edited', async () => {
    const { ref, element, editor } = await renderDirective(note)
    editAndLeave(element, editor, () => {
      $setText('first', 'Read me')
    })
    expect(ref.current!.getMarkdown()).toBe(':::note[Read me]\nBody text.\n:::')
  })

  it('does not extend to a paragraph started with Enter', async () => {
    const { ref, element, editor } = await renderDirective(note)
    editAndLeave(element, editor, () => {
      $getTitle().selectEnd().insertParagraph()?.selectEnd().insertText('New')
    })
    expect(ref.current!.getMarkdown()).toBe(':::note[Read this first]\nNew\n\nBody text.\n:::')
  })

  it('ends at a blank line typed in it', async () => {
    const { ref, element, editor } = await renderDirective(note)
    editAndLeave(element, editor, () => {
      $setText('first', 'Read this')
      $getTitle().selectEnd().insertNodes([$createLineBreakNode(), $createLineBreakNode()])
      $getTitle().selectEnd().insertText('first')
    })
    expect(ref.current!.getMarkdown()).toBe(':::note[Read this]\nfirst\n\nBody text.\n:::')
  })

  it.each([
    ['a container directive', note, ':::note[a \\<b> \\*c\\* \\&amp; \\:d]\nBody text.\n:::'],
    ['a leaf directive', '::aside[Title]', '::aside[a \\<b> \\*c\\* \\&amp; \\:d]']
  ])('keeps characters that look like Markdown in the title of %s', async (_, markdown, expected) => {
    const title = 'a <b> *c* &amp; :d'
    const { ref, unmount, element, editor } = await renderDirective(markdown)
    editAndLeave(element, editor, () => {
      $setText('first', title)
    })
    expect(ref.current!.getMarkdown()).toBe(expected)
    unmount()
    await expectToReload(expected, title)
  })

  it.each([
    ['c]d', ':::note\n`c]d`\n\nBody text.\n:::'],
    ['a[0', ':::note\n`a[0`\n\nBody text.\n:::'],
    ['a[0]', ':::note[`a[0]`]\nBody text.\n:::']
  ])('survives a reload with the inline code %s', async (code, expected) => {
    const { ref, unmount, element, editor } = await renderDirective(note)
    editAndLeave(element, editor, () => {
      $setCode(code)
    })
    expect(ref.current!.getMarkdown()).toBe(expected)
    unmount()
    await expectToReload(expected, code)
  })

  it.each([
    ['a]b', ':::note\n<img height="10" width="20" alt="a]b" src="/a.png" />\n\nBody text.\n:::'],
    ['a[b]', ':::note[<img height="10" width="20" alt="a[b]" src="/a.png" />]\nBody text.\n:::']
  ])('survives a resized image with the alt text %s', async (alt, expected) => {
    const escaped = alt.replace(/[[\]]/g, '\\$&')
    const { ref, unmount, element, editor } = await renderDirective(`:::note[![${escaped}](/a.png)]\nBody text.\n:::`)
    editAndLeave(element, editor, () => {
      const image = $getTitle().getFirstChild()
      if (!$isImageNode(image)) throw new Error('Expected an image')
      image.setWidthAndHeight(20, 10)
    })
    expect(ref.current!.getMarkdown()).toBe(expected)
    unmount()
    await expectToReload(expected, '')
  })

  it('takes in the body merged into it', async () => {
    const { ref, unmount, element, editor } = await renderDirective(note)
    editAndLeave(element, editor, () => {
      const body = $getRoot().getLastChild()
      if (!$isElementNode(body)) throw new Error('Expected directive body')
      $getTitle().append(...body.getChildren())
      body.remove()
    })
    const saved = ':::note[Read this firstBody text.]\n:::'
    expect(ref.current!.getMarkdown()).toBe(saved)
    unmount()
    await expectToReload(saved, 'Read this firstBody text.')
  })

  it('is removed with its paragraph without promoting the body', async () => {
    const { ref, element, editor } = await renderDirective(note)
    editAndLeave(element, editor, () => {
      $getTitle().remove()
    })
    expect(ref.current!.getMarkdown()).toBe(':::note\nBody text.\n:::')
  })

  it('is not added to a directive without one', async () => {
    const { ref, element, editor } = await renderDirective(':::note\nFirst\n\nSecond\n:::')
    editAndLeave(element, editor, () => {
      $setText('first', 'Changed')
    })
    expect(ref.current!.getMarkdown()).toBe(':::note\nChanged\n\nSecond\n:::')
  })
})
