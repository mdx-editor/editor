import { Realm } from '@mdxeditor/gurx'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { $getRoot, BLUR_COMMAND, FOCUS_COMMAND, SELECTION_CHANGE_COMMAND, getNearestEditorFromDOMNode, type LexicalEditor } from 'lexical'
import React from 'react'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { AdmonitionDirectiveDescriptor } from '../directive-editors/AdmonitionDirectiveDescriptor'
import { MDXEditor, type MDXEditorMethods } from '../MDXEditor'
import { activeEditor$, editorInFocus$, rootEditor$ } from '../plugins/core'
import { directivesPlugin } from '../plugins/directives'
import { tablePlugin } from '../plugins/table'
import { toolbarPlugin } from '../plugins/toolbar'
import { KitchenSinkToolbar } from '../plugins/toolbar/components/KitchenSinkToolbar'

function renderAdmonitionEditor(markdown: string) {
  let realm!: Realm
  const ref = React.createRef<MDXEditorMethods>()
  const rendered = render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      plugins={[
        {
          postInit: (r) => {
            realm = r
          }
        },
        directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] }),
        tablePlugin(),
        toolbarPlugin({ toolbarContents: () => <KitchenSinkToolbar /> })
      ]}
    />
  )
  return { ...rendered, realm, ref }
}

async function focusAdmonition(container: HTMLElement, editorCount = 2) {
  await waitFor(() => {
    expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(editorCount)
  })
  const [rootElement, nestedElement] = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')
  const nestedEditor = getNearestEditorFromDOMNode(nestedElement)!
  act(() => {
    nestedEditor.update(
      () => {
        $getRoot().selectEnd()
      },
      { discrete: true }
    )
    nestedEditor.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined)
  })
  return { rootElement, nestedEditor }
}

const insertAdmonitionButton = (container: HTMLElement) => container.querySelector('button[aria-label="Insert Admonition"]')

describe('nested editor focus state', () => {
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

  it('keeps the admonition toolbar when focus leaves the editor (#469)', async () => {
    const { container, realm } = renderAdmonitionEditor(':::note\nhello\n:::\n\nafter')
    const { nestedEditor } = await focusAdmonition(container)
    expect(insertAdmonitionButton(container)).toBeNull()

    act(() => {
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: null }))
    })

    // Toolbar actions still target the admonition, so the toolbar must not offer InsertAdmonition.
    expect(realm.getValue(activeEditor$)).toBe(nestedEditor)
    expect(realm.getValue(editorInFocus$)?.editorRef).toBe(nestedEditor)
    expect(insertAdmonitionButton(container)).toBeNull()
  })

  it('keeps saved edits when changing the admonition type after an outside blur', async () => {
    const { container, ref } = renderAdmonitionEditor(':::note\nhello\n:::')
    const { nestedEditor } = await focusAdmonition(container)
    act(() => {
      nestedEditor.update(
        () => {
          $getRoot().selectEnd().insertText(' world')
        },
        { discrete: true }
      )
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur'))
    })
    expect(ref.current!.getMarkdown()).toContain('hello world')
    // Radix scrolls the active option into view, which jsdom does not implement.
    HTMLElement.prototype.scrollIntoView = vi.fn()
    onTestFinished(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    })
    const trigger = screen.getByRole('combobox', { name: 'Admonition type' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Tip' }), { key: 'Enter' })
    await waitFor(() => {
      expect(ref.current!.getMarkdown()).toContain(':::tip\nhello world\n:::')
    })
    expect(trigger).toHaveTextContent('Tip')
  })

  it('leaves the admonition toolbar when a table cell takes focus after an outside blur', async () => {
    const { container, realm } = renderAdmonitionEditor(':::note\nhello\n:::\n\n| A |\n| --- |\n| B |')
    const { nestedEditor } = await focusAdmonition(container, 4)
    const cell = container.querySelector<HTMLElement & { __lexicalEditor: LexicalEditor }>('td [contenteditable="true"]')!.__lexicalEditor
    await act(async () => {
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur'))
      cell.dispatchCommand(FOCUS_COMMAND, new FocusEvent('focus'))
      cell.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined)
      await Promise.resolve()
    })
    expect(realm.getValue(activeEditor$)).toBe(cell)
    expect(insertAdmonitionButton(container)).not.toBeNull()
  })

  it('focuses the nested editor that has the caret only after a click in the node around it', async () => {
    const { container } = renderAdmonitionEditor('| hello |\n| --- |\n| cell |')
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(3)
    })
    const [root, , cell] = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')
    act(() => {
      root.focus()
    })
    document.getSelection()!.collapse(cell.querySelector('p')!, 0)
    // Pressing the resize handle of an image and releasing it elsewhere is a click on the root.
    fireEvent.click(root)
    expect(document.activeElement).toBe(root)
    fireEvent.click(cell.closest('td')!)
    expect(document.activeElement).toBe(cell)
  })

  it('clears the focus state when focus moves elsewhere inside the editor', async () => {
    const { container, realm } = renderAdmonitionEditor(':::note\nhello\n:::\n\nafter')
    const { rootElement, nestedEditor } = await focusAdmonition(container)

    act(() => {
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: rootElement }))
    })

    expect(realm.getValue(editorInFocus$)).toBeNull()
  })

  it('clears the focus state when the focused nested editor unmounts', async () => {
    const { container, realm, ref } = renderAdmonitionEditor(':::note\nhello\n:::')
    await focusAdmonition(container)

    act(() => {
      ref.current!.setMarkdown('plain text')
    })
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(1)
    })

    expect(realm.getValue(editorInFocus$)).toBeNull()
    expect(realm.getValue(activeEditor$)).toBe(realm.getValue(rootEditor$))
    expect(insertAdmonitionButton(container)).not.toBeNull()
  })
})
