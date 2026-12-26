import { Realm } from '@mdxeditor/gurx'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  $getRoot,
  BLUR_COMMAND,
  FOCUS_COMMAND,
  SELECTION_CHANGE_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  getNearestEditorFromDOMNode,
  type LexicalEditor
} from 'lexical'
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
  })

  afterAll(() => {
    vi.unstubAllGlobals()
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

  it.each([
    ['an admonition', ':::note\nhello\n:::', 1],
    ['a table cell', '| hello |\n| --- |\n| cell |', 2]
  ])('saves the text typed in %s when focus leaves the toolbar for another place', async (_, markdown, index) => {
    const { container, realm, ref } = renderAdmonitionEditor(markdown)
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(index + 1)
    })
    const element = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[index]
    const editor = getNearestEditorFromDOMNode(element)!
    act(() => {
      element.focus()
    })
    act(() => {
      editor.update(
        () => {
          $getRoot().selectEnd().insertText(' world')
        },
        { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
      )
    })
    const activeCells = container.querySelectorAll('[data-active="true"]').length
    act(() => {
      container.querySelector<HTMLElement>('[data-toolbar-item]')!.focus()
    })
    // Toolbar actions still target the nested editor, and saving would add an Undo step before them.
    expect(ref.current!.getMarkdown()).not.toContain(' world')
    expect(realm.getValue(activeEditor$)).toBe(editor)
    expect(container.querySelectorAll('[data-active="true"]')).toHaveLength(activeCells)
    act(() => {
      container.querySelector<HTMLElement>('[contenteditable="true"]')!.focus()
    })
    expect(ref.current!.getMarkdown()).toContain(' world')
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
